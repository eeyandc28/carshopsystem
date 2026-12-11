const express = require('express');
const crypto = require('crypto');
const supabase = require('../lib/supabase');

const router = express.Router();

const PLACEHOLDER_VINS = new Set(['', 'n/a', 'na', 'none', 'nil', '-', '--', '0', 'unknown']);

const normalizeVin = (vin, plateNumber) => {
    const trimmed = String(vin ?? '').trim();
    if (PLACEHOLDER_VINS.has(trimmed.toLowerCase())) {
        const cleanPlate = String(plateNumber || 'VEH').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);
        const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
        return `NA-${cleanPlate || 'VEH'}-${suffix}`;
    }
    return trimmed;
};

const releaseSoftDeletedConflicts = async (plateNumber, vin) => {
    try {
        const checks = [];
        if (plateNumber) {
            checks.push(
                supabase
                    .from('vehicles')
                    .select('id, plate_number, vin')
                    .eq('plate_number', plateNumber)
                    .not('deleted_at', 'is', null)
            );
        }
        if (vin) {
            checks.push(
                supabase
                    .from('vehicles')
                    .select('id, plate_number, vin')
                    .eq('vin', vin)
                    .not('deleted_at', 'is', null)
            );
        }

        const results = await Promise.all(checks);
        const seen = new Set();
        for (const res of results) {
            for (const row of (res.data || [])) {
                if (seen.has(row.id)) continue;
                seen.add(row.id);
                const tag = `_D${row.id}`;
                const nextPlate = row.plate_number === plateNumber
                    ? `${String(row.plate_number).slice(0, Math.max(1, 20 - tag.length))}${tag}`
                    : row.plate_number;
                const nextVin = row.vin === vin
                    ? `${String(row.vin).slice(0, Math.max(1, 50 - tag.length))}${tag}`
                    : row.vin;
                await supabase
                    .from('vehicles')
                    .update({ plate_number: nextPlate, vin: nextVin })
                    .eq('id', row.id);
            }
        }
    } catch {
        // Non-fatal: continue to insert and let DB report any remaining conflict
    }
};

const formatVehicleDbError = (err, fallbackMessage) => {
    const code = err?.code;
    const msg = String(err?.message || '');
    const details = String(err?.details || '');
    const combined = `${msg} ${details}`.toLowerCase();

    if (code === '23505') {
        if (combined.includes('plate_number')) {
            return { status: 422, message: 'A vehicle with this plate number is already registered.' };
        }
        if (combined.includes('vin')) {
            return { status: 422, message: 'A vehicle with this VIN / chassis number is already registered.' };
        }
        return { status: 422, message: 'Duplicate vehicle record (plate number or VIN already exists).' };
    }
    if (code === '22001') {
        return { status: 422, message: 'One of the fields exceeds the maximum allowed length (e.g., plate number max 20 chars, VIN max 50 chars).' };
    }
    if (code === '23503') {
        return { status: 422, message: 'Selected customer does not exist.' };
    }
    if (code === '22P02') {
        return { status: 422, message: 'Invalid numeric value provided for customer, year, or mileage.' };
    }
    return { status: 500, message: err?.message ? `${fallbackMessage}: ${err.message}` : fallbackMessage };
};

// GET /vehicles
router.get('/', async (req, res) => {
    try {
        let query = supabase
            .from('vehicles')
            .select('*, customer:customers(*)')
            .is('deleted_at', null)
            .order('created_at', { ascending: false });

        if (req.query.customer_id) {
            query = query.eq('customer_id', parseInt(req.query.customer_id, 10));
        }

        const { data, error } = await query;

        if (error) throw error;

        res.json({ data });
    } catch (err) {
        res.status(500).json({ message: 'Failed to fetch vehicles', error: err.message });
    }
});

// POST /vehicles
router.post('/', async (req, res) => {
    try {
        const { customer_id, plate_number, vin, brand, model, year, transmission, fuel_type, mileage, color } = req.body;

        const cleanPlate = String(plate_number ?? '').trim();
        const cleanBrand = String(brand ?? '').trim();
        const cleanModel = String(model ?? '').trim();
        const cleanTransmission = String(transmission ?? '').trim();
        const cleanFuel = String(fuel_type ?? '').trim();
        const cleanColor = String(color ?? '').trim();
        const parsedCustomerId = parseInt(customer_id, 10);
        const parsedYear = parseInt(year, 10);
        const parsedMileage = Math.max(0, parseInt(mileage, 10) || 0);

        if (!parsedCustomerId || !cleanPlate || !cleanBrand || !cleanModel || !parsedYear || !cleanTransmission || !cleanFuel || !cleanColor) {
            return res.status(422).json({ message: 'Please fill in all required vehicle fields.' });
        }

        const finalVin = normalizeVin(vin, cleanPlate);

        // Free any soft-deleted vehicle holding the same plate_number or VIN
        await releaseSoftDeletedConflicts(cleanPlate, finalVin);

        const { data, error } = await supabase
            .from('vehicles')
            .insert({
                customer_id: parsedCustomerId,
                plate_number: cleanPlate,
                vin: finalVin,
                brand: cleanBrand,
                model: cleanModel,
                year: parsedYear,
                transmission: cleanTransmission,
                fuel_type: cleanFuel,
                mileage: parsedMileage,
                color: cleanColor
            })
            .select('*, customer:customers(*)')
            .single();

        if (error) throw error;

        res.status(201).json({ data });
    } catch (err) {
        console.error('Create vehicle error:', err);
        const formatted = formatVehicleDbError(err, 'Failed to create vehicle');
        res.status(formatted.status).json({ message: formatted.message, error: err.message });
    }
});

// GET /vehicles/:id
router.get('/:id', async (req, res) => {
    try {
        const { data: vehicle, error } = await supabase
            .from('vehicles')
            .select('*, customer:customers(*)')
            .eq('id', req.params.id)
            .is('deleted_at', null)
            .single();

        if (error) return res.status(404).json({ message: 'Vehicle not found' });

        // Get job orders for this vehicle
        const { data: jobOrders } = await supabase
            .from('job_orders')
            .select('*, service_advisor:users!job_orders_service_advisor_id_fkey(id, name, email)')
            .eq('vehicle_id', req.params.id)
            .is('deleted_at', null)
            .order('created_at', { ascending: false });

        vehicle.job_orders = jobOrders || [];

        res.json({ data: vehicle });
    } catch (err) {
        res.status(500).json({ message: 'Failed to fetch vehicle', error: err.message });
    }
});

// PUT / PATCH /vehicles/:id
const updateVehicleHandler = async (req, res) => {
    try {
        const updates = {};
        const fields = ['customer_id', 'plate_number', 'vin', 'brand', 'model', 'year', 'transmission', 'fuel_type', 'mileage', 'color'];

        fields.forEach(field => {
            if (req.body[field] !== undefined) {
                updates[field] = typeof req.body[field] === 'string' ? req.body[field].trim() : req.body[field];
            }
        });

        if (updates.customer_id !== undefined) updates.customer_id = parseInt(updates.customer_id, 10);
        if (updates.year !== undefined) updates.year = parseInt(updates.year, 10);
        if (updates.mileage !== undefined) updates.mileage = Math.max(0, parseInt(updates.mileage, 10) || 0);
        if (updates.vin !== undefined && PLACEHOLDER_VINS.has(String(updates.vin).toLowerCase())) {
            updates.vin = normalizeVin(updates.vin, updates.plate_number || `ID${req.params.id}`);
        }
        updates.updated_at = new Date();

        await releaseSoftDeletedConflicts(updates.plate_number, updates.vin);

        const { data, error } = await supabase
            .from('vehicles')
            .update(updates)
            .eq('id', req.params.id)
            .select('*, customer:customers(*)')
            .single();

        if (error) throw error;

        res.json({ data });
    } catch (err) {
        console.error('Update vehicle error:', err);
        const formatted = formatVehicleDbError(err, 'Failed to update vehicle');
        res.status(formatted.status).json({ message: formatted.message, error: err.message });
    }
};
router.put('/:id', updateVehicleHandler);
router.patch('/:id', updateVehicleHandler);

// DELETE /vehicles/:id
router.delete('/:id', async (req, res) => {
    try {
        const { data: existing } = await supabase
            .from('vehicles')
            .select('id, plate_number, vin')
            .eq('id', req.params.id)
            .single();

        const tag = `_D${req.params.id}`;
        const deleteUpdate = { deleted_at: new Date() };
        if (existing?.plate_number && !String(existing.plate_number).endsWith(tag)) {
            deleteUpdate.plate_number = `${String(existing.plate_number).slice(0, Math.max(1, 20 - tag.length))}${tag}`;
        }
        if (existing?.vin && !String(existing.vin).endsWith(tag)) {
            deleteUpdate.vin = `${String(existing.vin).slice(0, Math.max(1, 50 - tag.length))}${tag}`;
        }

        const { error } = await supabase
            .from('vehicles')
            .update(deleteUpdate)
            .eq('id', req.params.id);

        if (error) throw error;

        res.status(204).send();
    } catch (err) {
        res.status(500).json({ message: 'Failed to delete vehicle', error: err.message });
    }
});

module.exports = router;
