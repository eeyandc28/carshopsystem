<?php

namespace App\Http\Controllers\API\V1;

use App\Http\Controllers\Controller;
use App\Models\JobOrder;
use App\Http\Resources\V1\JobOrderResource;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class JobOrderController extends Controller
{
    public function index()
    {
        return JobOrderResource::collection(JobOrder::with(['vehicle.customer', 'serviceAdvisor'])->latest()->paginate(10));
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'vehicle_id' => 'required|exists:vehicles,id',
            'description' => 'required|string',
            'recommendation' => 'nullable|string',
            'estimated_cost' => 'nullable|numeric',
            'promised_at' => 'nullable|date',
        ]);

        $data = [
            'job_order_number' => 'JO-' . strtoupper(Str::random(8)),
            'vehicle_id' => $validated['vehicle_id'],
            'service_advisor_id' => $request->user()?->id ?? 1,
            'complaint' => $validated['description'],
            'recommendation' => $validated['recommendation'] ?? null,
            'estimated_cost' => $validated['estimated_cost'] ?? 0,
            'status' => 'pending',
            'estimated_completion' => $validated['promised_at'] ?? null,
        ];

        $jobOrder = JobOrder::create($data);

        return new JobOrderResource($jobOrder);
    }

    public function show(JobOrder $jobOrder)
    {
        return new JobOrderResource($jobOrder->load(['vehicle.customer', 'serviceAdvisor', 'mechanic', 'payments']));
    }

    public function update(Request $request, JobOrder $jobOrder)
    {
        $validated = $request->validate([
            'status' => 'sometimes|required|in:pending,diagnosing,waiting_for_parts,in_progress,completed,released,cancelled',
            'description' => 'sometimes|required|string',
            'diagnosis' => 'nullable|string',
            'repair_action' => 'nullable|string',
            'recommendation' => 'nullable|string',
            'promised_at' => 'nullable|date',
            'cancellation_reason' => 'nullable|string',
        ]);

        if ($jobOrder->status === 'released') {
            if (isset($validated['status']) && $validated['status'] !== 'released') {
                return response()->json([
                    'message' => 'Status cannot be changed once the job order is released.'
                ], 422);
            }

            if (array_key_exists('promised_at', $validated)) {
                $existingDate = $jobOrder->estimated_completion
                    ? substr((string) $jobOrder->estimated_completion, 0, 10)
                    : '';
                $incomingDate = $validated['promised_at']
                    ? substr((string) $validated['promised_at'], 0, 10)
                    : '';

                if ($incomingDate !== $existingDate) {
                    return response()->json([
                        'message' => 'Promised delivery date is locked once the job order is released.'
                    ], 422);
                }
            }

            unset($validated['status'], $validated['promised_at'], $validated['estimated_completion']);
        }

        if (isset($validated['description'])) {
            $validated['complaint'] = $validated['description'];
        }
        if (array_key_exists('promised_at', $validated)) {
            $validated['estimated_completion'] = $validated['promised_at'];
        }

        $previousStatus = $jobOrder->status;

        // If transitioning to cancelled
        if (isset($validated['status']) && $validated['status'] === 'cancelled' && $previousStatus !== 'cancelled') {
            $validated['cancelled_at'] = now();
            if ($previousStatus === 'released') {
                self::restoreJobOrderInventoryStock($jobOrder);
            }
        }

        // If reopening from cancelled
        if (isset($validated['status']) && $validated['status'] !== 'cancelled' && $previousStatus === 'cancelled') {
            $validated['cancelled_at'] = null;
            $validated['cancellation_reason'] = null;
        }

        $jobOrder->update($validated);

        // Deduct inventory for Required items ONLY when status transitions to 'released'
        if ($previousStatus !== 'released' && $jobOrder->status === 'released') {
            self::deductJobOrderInventoryStock($jobOrder);
        }

        return new JobOrderResource($jobOrder);
    }

    public function cancel(Request $request, JobOrder $jobOrder)
    {
        $validated = $request->validate([
            'reason' => 'nullable|string',
        ]);

        if ($jobOrder->status !== 'pending') {
            return response()->json([
                'message' => 'Only pending job orders can be cancelled.'
            ], 422);
        }

        $jobOrder->update([
            'status' => 'cancelled',
            'cancellation_reason' => $validated['reason'] ?? 'Cancelled by user',
            'cancelled_at' => now(),
        ]);

        return new JobOrderResource($jobOrder);
    }

    protected static function restoreJobOrderInventoryStock($jobOrder)
    {
        $items = \App\Models\JobOrderItem::where('job_order_id', $jobOrder->id)->get();
        foreach ($items as $item) {
            if (!JobOrderItemController::isEffectivelyRequired($item)) {
                continue;
            }
            $hasSeparateChildren = JobOrderItemController::getIncludedChildItems($item)->isNotEmpty();
            JobOrderItemController::adjustStockForItem($item, 'restore', !$hasSeparateChildren);
        }
    }

    protected static function deductJobOrderInventoryStock($jobOrder)
    {
        $items = \App\Models\JobOrderItem::where('job_order_id', $jobOrder->id)->get();
        foreach ($items as $item) {
            if (!JobOrderItemController::isEffectivelyRequired($item)) {
                continue;
            }
            $hasSeparateChildren = JobOrderItemController::getIncludedChildItems($item)->isNotEmpty();
            JobOrderItemController::adjustStockForItem($item, 'deduct', !$hasSeparateChildren);
        }
    }

    public function destroy(JobOrder $jobOrder)
    {
        if ($jobOrder->status === 'released') {
            self::restoreJobOrderInventoryStock($jobOrder);
        }
        $jobOrder->delete();

        return response()->json(null, 204);
    }
}
