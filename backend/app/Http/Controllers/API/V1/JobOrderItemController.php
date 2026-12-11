<?php

namespace App\Http\Controllers\API\V1;

use App\Http\Controllers\Controller;
use App\Models\JobOrder;
use App\Models\JobOrderItem;
use App\Models\Inventory;
use App\Models\Service;
use Illuminate\Http\Request;

class JobOrderItemController extends Controller
{
    public static function isRequired(?string $category): bool
    {
        return strtolower(trim((string) $category)) === 'required';
    }

    public static function isRecommendation(?string $category): bool
    {
        return strtolower(trim((string) $category)) === 'recommendation';
    }

    public static function stripIncludedSuffix(?string $description): string
    {
        $desc = trim((string) $description);
        return trim((string) preg_replace('/\s*[\(\[]Included with .+[\)\]]\s*$/i', '', $desc));
    }

    public static function isChildInclusionItem(JobOrderItem $item): bool
    {
        $desc = strtolower((string) $item->description);
        return str_contains($desc, '(included with ') || str_contains($desc, '[included with ');
    }

    public static function findParentItemForChild(JobOrderItem $child): ?JobOrderItem
    {
        if (preg_match('/[\(\[]Included with (.+)[\)\]]\s*$/i', (string) $child->description, $m)) {
            $parentName = strtolower(trim($m[1]));
            return JobOrderItem::where('job_order_id', $child->job_order_id)
                ->where('id', '!=', $child->id)
                ->whereRaw('LOWER(TRIM(description)) = ?', [$parentName])
                ->first();
        }
        return null;
    }

    public static function isEffectivelyRequired(JobOrderItem $item): bool
    {
        if (self::isRequired($item->category)) {
            return true;
        }
        if (self::isChildInclusionItem($item)) {
            $parent = self::findParentItemForChild($item);
            if ($parent && self::isRequired($parent->category)) {
                return true;
            }
        }
        return false;
    }

    public static function isEffectivelyRecommendation(JobOrderItem $item): bool
    {
        if (self::isRecommendation($item->category)) {
            return true;
        }
        if (self::isChildInclusionItem($item)) {
            $parent = self::findParentItemForChild($item);
            if ($parent && self::isRecommendation($parent->category)) {
                return true;
            }
        }
        return false;
    }

    public static function getIncludedChildItems(JobOrderItem $item)
    {
        return JobOrderItem::where('job_order_id', $item->job_order_id)
            ->where('id', '!=', $item->id)
            ->where(function ($q) use ($item) {
                $q->where('description', 'like', "%(Included with {$item->description})%")
                  ->orWhere('description', 'like', "%[Included with {$item->description}]%");
            })
            ->get();
    }

    public static function resolveInventoryId(?int $explicitId, string $description): ?int
    {
        if ($explicitId) {
            return $explicitId;
        }

        $cleanName = strtolower(self::stripIncludedSuffix($description));
        if ($cleanName === '') {
            return null;
        }

        $invMatch = Inventory::whereRaw('LOWER(TRIM(name)) = ?', [$cleanName])
            ->orWhereRaw('LOWER(TRIM(part_number)) = ?', [$cleanName])
            ->first();

        return $invMatch ? (int) $invMatch->id : null;
    }

    public static function adjustStockForItem(JobOrderItem $item, string $direction, bool $includeCatalogInclusions = true, ?float $overrideQty = null): void
    {
        $effectiveQty = $overrideQty !== null ? (float) $overrideQty : (float) $item->quantity;
        $qty = max(0, (int) round($effectiveQty));
        $invId = self::resolveInventoryId($item->inventory_id ? (int) $item->inventory_id : null, (string) $item->description);

        if ($invId && $qty > 0) {
            if (!$item->inventory_id) {
                $item->inventory_id = $invId;
                $item->save();
            }
            $inv = Inventory::find($invId);
            if ($inv) {
                if ($direction === 'deduct') {
                    $inv->decrement('stock_quantity', $qty);
                } else {
                    $inv->increment('stock_quantity', $qty);
                }
            }
        }

        if ($includeCatalogInclusions && !self::isChildInclusionItem($item) && $effectiveQty > 0) {
            $service = Service::whereRaw('LOWER(TRIM(name)) = ?', [strtolower(trim((string) $item->description))])->first();
            if ($service && !empty($service->inclusions)) {
                $inclusions = is_array($service->inclusions) ? $service->inclusions : (json_decode($service->inclusions, true) ?: []);
                foreach ($inclusions as $inc) {
                    $incInvId = !empty($inc['inventory_id']) ? (int) $inc['inventory_id'] : null;
                    if (!$incInvId && !empty($inc['name'])) {
                        $incInvId = self::resolveInventoryId(null, (string) $inc['name']);
                    }
                    if ($incInvId) {
                        $incInv = Inventory::find($incInvId);
                        if ($incInv) {
                            $incQty = max(0, (int) round((float) ($inc['quantity'] ?? 1) * $effectiveQty));
                            if ($incQty > 0) {
                                if ($direction === 'deduct') {
                                    $incInv->decrement('stock_quantity', $incQty);
                                } else {
                                    $incInv->increment('stock_quantity', $incQty);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    public function index($jobOrderId)
    {
        $items = JobOrderItem::where('job_order_id', $jobOrderId)
            ->orderBy('id', 'asc')
            ->get();

        return response()->json([
            'data' => $items
        ]);
    }

    public function store(Request $request, $jobOrderId)
    {
        $jobOrder = JobOrder::findOrFail($jobOrderId);
        if ($jobOrder->payment_status === 'paid') {
            return response()->json([
                'message' => 'Cannot add items to a paid job order.'
            ], 422);
        }

        $validated = $request->validate([
            'item_type' => 'required|string',
            'description' => 'required|string',
            'condition' => 'nullable|string|max:100',
            'category' => 'nullable|string|max:50',
            'parent_category' => 'nullable|string|max:50',
            'has_child_inclusions' => 'nullable|boolean',
            'quantity' => 'required|numeric|min:0.01',
            'unit_price' => 'required|numeric|min:0',
            'inventory_id' => 'nullable',
        ]);

        $totalPrice = round((float) $validated['quantity'] * (float) $validated['unit_price'], 2);

        $explicitInvId = !empty($validated['inventory_id']) ? (int) $validated['inventory_id'] : null;
        $inventoryId = self::resolveInventoryId($explicitInvId, $validated['description']);

        $item = JobOrderItem::create([
            'job_order_id' => $jobOrderId,
            'inventory_id' => $inventoryId,
            'item_type' => $validated['item_type'] ?? 'part',
            'description' => $validated['description'],
            'condition' => $validated['condition'] ?? null,
            'category' => $validated['category'] ?? null,
            'quantity' => $validated['quantity'],
            'unit_price' => $validated['unit_price'],
            'total_price' => $totalPrice,
        ]);

        // Inventory is deducted ONLY when the job order is already released and the item is Required
        // (or an included child of a Required parent). For non-released orders, deduction happens
        // when the job order status transitions to 'released'.
        if ($jobOrder->status === 'released') {
            $isReq = self::isRequired($validated['category'] ?? null)
                || self::isRequired($validated['parent_category'] ?? null)
                || self::isEffectivelyRequired($item);

            if ($isReq) {
                $deductCatalogInclusions = !($validated['has_child_inclusions'] ?? false);
                self::adjustStockForItem($item, 'deduct', $deductCatalogInclusions);
            }
        }

        // Update actual_cost in job order
        $totalActual = JobOrderItem::where('job_order_id', $jobOrderId)->sum('total_price');
        $jobOrder->update(['actual_cost' => $totalActual]);

        return response()->json([
            'data' => $item
        ], 201);
    }

    public function update(Request $request, $itemId)
    {
        $item = JobOrderItem::findOrFail($itemId);
        $jobOrder = JobOrder::findOrFail($item->job_order_id);

        $validated = $request->validate([
            'condition' => 'sometimes|nullable|string|max:100',
            'category' => 'sometimes|nullable|string|max:50',
            'quantity' => 'sometimes|required|numeric|min:0.01',
        ]);

        if (array_key_exists('quantity', $validated) && $jobOrder->payment_status === 'paid') {
            return response()->json([
                'message' => 'Cannot edit item quantity on a paid job order.'
            ], 422);
        }

        $wasRequired = self::isEffectivelyRequired($item);
        $oldQty = (float) $item->quantity;

        $updates = [];
        if (array_key_exists('condition', $validated)) {
            $updates['condition'] = $validated['condition'] ?: null;
        }
        if (array_key_exists('category', $validated)) {
            $updates['category'] = $validated['category'] ?: null;
        }
        if (array_key_exists('quantity', $validated)) {
            $newQty = (float) $validated['quantity'];
            $updates['quantity'] = $newQty;
            $updates['total_price'] = round($newQty * (float) $item->unit_price, 2);
        }

        if (!empty($updates)) {
            $item->update($updates);
        }

        if (array_key_exists('quantity', $validated)) {
            $totalActual = JobOrderItem::where('job_order_id', $jobOrder->id)->sum('total_price');
            $jobOrder->update(['actual_cost' => $totalActual]);
        }

        // Reconcile inventory ONLY if the job order is already released
        if ($jobOrder->status === 'released' && (array_key_exists('category', $validated) || array_key_exists('quantity', $validated))) {
            $isNowRequired = self::isEffectivelyRequired($item);
            $newQty = (float) $item->quantity;
            $childItems = self::getIncludedChildItems($item);

            if (!$wasRequired && $isNowRequired) {
                self::adjustStockForItem($item, 'deduct', $childItems->isEmpty(), $newQty);
                foreach ($childItems as $child) {
                    self::adjustStockForItem($child, 'deduct', false);
                }
            } elseif ($wasRequired && !$isNowRequired) {
                self::adjustStockForItem($item, 'restore', $childItems->isEmpty(), $oldQty);
                foreach ($childItems as $child) {
                    self::adjustStockForItem($child, 'restore', false);
                }
            } elseif ($wasRequired && $isNowRequired && $oldQty !== $newQty) {
                $delta = $newQty - $oldQty;
                if ($delta > 0) {
                    self::adjustStockForItem($item, 'deduct', $childItems->isEmpty(), $delta);
                } elseif ($delta < 0) {
                    self::adjustStockForItem($item, 'restore', $childItems->isEmpty(), abs($delta));
                }
            }
        }

        return response()->json([
            'data' => $item
        ]);
    }

    public function destroy($itemId)
    {
        $item = JobOrderItem::findOrFail($itemId);
        $jobOrderId = $item->job_order_id;
        $jobOrder = JobOrder::findOrFail($jobOrderId);

        if ($jobOrder->payment_status === 'paid') {
            return response()->json([
                'message' => 'Cannot remove items from a paid job order.'
            ], 422);
        }

        // Only restore stock if the job order was released (when Required items were deducted)
        $shouldRestoreStock = ($jobOrder->status === 'released') && self::isEffectivelyRequired($item);
        $includedChildItems = self::getIncludedChildItems($item);

        // 1. Restore parent item stock (and catalog inclusions ONLY if no separate child rows exist)
        if ($shouldRestoreStock) {
            self::adjustStockForItem($item, 'restore', $includedChildItems->isEmpty());
        }

        // 2. Cascade delete any child package inclusions belonging to this item in the same job order
        foreach ($includedChildItems as $child) {
            if ($shouldRestoreStock) {
                self::adjustStockForItem($child, 'restore', false);
            }
            $child->delete();
        }

        $item->delete();

        // 3. Update actual_cost in job order
        $totalActual = JobOrderItem::where('job_order_id', $jobOrderId)->sum('total_price');
        $jobOrder->update(['actual_cost' => $totalActual]);

        return response()->json(null, 204);
    }
}
