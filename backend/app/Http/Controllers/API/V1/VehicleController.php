<?php

namespace App\Http\Controllers\API\V1;

use App\Http\Controllers\Controller;
use App\Models\Vehicle;
use App\Http\Resources\V1\VehicleResource;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class VehicleController extends Controller
{
    private const PLACEHOLDER_VINS = ['', 'n/a', 'na', 'none', 'nil', '-', '--', '0', 'unknown'];

    private function normalizeVin(?string $vin, ?string $plateNumber): string
    {
        $trimmed = trim((string) $vin);
        if (in_array(strtolower($trimmed), self::PLACEHOLDER_VINS, true)) {
            $cleanPlate = strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', (string) $plateNumber), 0, 12)) ?: 'VEH';
            return 'NA-' . $cleanPlate . '-' . strtoupper(Str::random(6));
        }
        return $trimmed;
    }

    private function releaseSoftDeletedConflicts(?string $plateNumber, ?string $vin): void
    {
        $query = Vehicle::onlyTrashed();
        $query->where(function ($q) use ($plateNumber, $vin) {
            if ($plateNumber) {
                $q->orWhere('plate_number', $plateNumber);
            }
            if ($vin) {
                $q->orWhere('vin', $vin);
            }
        });

        foreach ($query->get() as $trashed) {
            $tag = '_D' . $trashed->id;
            $updates = [];
            if ($plateNumber && $trashed->plate_number === $plateNumber) {
                $updates['plate_number'] = substr($trashed->plate_number, 0, max(1, 20 - strlen($tag))) . $tag;
            }
            if ($vin && $trashed->vin === $vin) {
                $updates['vin'] = substr($trashed->vin, 0, max(1, 50 - strlen($tag))) . $tag;
            }
            if (!empty($updates)) {
                $trashed->update($updates);
            }
        }
    }

    public function index(Request $request)
    {
        $query = Vehicle::with('customer')->latest();
        if ($request->filled('customer_id')) {
            $query->where('customer_id', $request->customer_id);
        }
        return VehicleResource::collection($query->paginate(50));
    }

    public function store(Request $request)
    {
        $plate = trim((string) $request->input('plate_number', ''));
        $vin = $this->normalizeVin($request->input('vin'), $plate);
        $request->merge([
            'plate_number' => $plate,
            'vin' => $vin,
        ]);

        $this->releaseSoftDeletedConflicts($plate, $vin);

        $validated = $request->validate([
            'customer_id' => 'required|exists:customers,id',
            'plate_number' => ['required', 'string', 'max:20', Rule::unique('vehicles', 'plate_number')->whereNull('deleted_at')],
            'vin' => ['required', 'string', 'max:50', Rule::unique('vehicles', 'vin')->whereNull('deleted_at')],
            'brand' => 'required|string|max:100',
            'model' => 'required|string|max:100',
            'year' => 'required|integer|min:1900|max:' . (date('Y') + 1),
            'transmission' => 'required|string|max:50',
            'fuel_type' => 'required|string|max:50',
            'mileage' => 'required|integer|min:0',
            'color' => 'required|string|max:50',
        ]);

        $vehicle = Vehicle::create($validated);

        return new VehicleResource($vehicle->load('customer'));
    }

    public function show(Vehicle $vehicle)
    {
        return new VehicleResource($vehicle->load(['customer', 'jobOrders']));
    }

    public function update(Request $request, Vehicle $vehicle)
    {
        if ($request->has('plate_number')) {
            $request->merge(['plate_number' => trim((string) $request->input('plate_number'))]);
        }
        if ($request->has('vin')) {
            $rawVin = trim((string) $request->input('vin'));
            if (in_array(strtolower($rawVin), self::PLACEHOLDER_VINS, true)) {
                $rawVin = $this->normalizeVin($rawVin, $request->input('plate_number', $vehicle->plate_number));
            }
            $request->merge(['vin' => $rawVin]);
        }

        $this->releaseSoftDeletedConflicts($request->input('plate_number'), $request->input('vin'));

        $validated = $request->validate([
            'customer_id' => 'sometimes|required|exists:customers,id',
            'plate_number' => ['sometimes', 'required', 'string', 'max:20', Rule::unique('vehicles', 'plate_number')->ignore($vehicle->id)->whereNull('deleted_at')],
            'vin' => ['sometimes', 'required', 'string', 'max:50', Rule::unique('vehicles', 'vin')->ignore($vehicle->id)->whereNull('deleted_at')],
            'brand' => 'sometimes|required|string|max:100',
            'model' => 'sometimes|required|string|max:100',
            'year' => 'sometimes|required|integer|min:1900|max:' . (date('Y') + 1),
            'transmission' => 'sometimes|required|string|max:50',
            'fuel_type' => 'sometimes|required|string|max:50',
            'mileage' => 'sometimes|required|integer|min:0',
            'color' => 'sometimes|required|string|max:50',
        ]);

        $vehicle->update($validated);

        return new VehicleResource($vehicle->load('customer'));
    }

    public function destroy(Vehicle $vehicle)
    {
        $tag = '_D' . $vehicle->id;
        $vehicle->update([
            'plate_number' => substr($vehicle->plate_number, 0, max(1, 20 - strlen($tag))) . $tag,
            'vin' => substr($vehicle->vin, 0, max(1, 50 - strlen($tag))) . $tag,
        ]);
        $vehicle->delete();

        return response()->json(null, 204);
    }
}
