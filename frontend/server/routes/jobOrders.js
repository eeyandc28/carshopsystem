const express = require('express');
const crypto = require('crypto');
const supabase = require('../lib/supabase');

const router = express.Router();

const RECOMMENDATION_TAG_REGEX = /\n?<!--RECOMMENDATION:(.*?)-->/s;

function packRecommendationIntoComplaint(complaint, recommendation) {
    const cleanComplaint = (complaint || '').replace(RECOMMENDATION_TAG_REGEX, '').trim();
    const cleanRec = (recommendation || '').trim();
    if (cleanRec) {
        return cleanComplaint
            ? `${cleanComplaint}\n<!--RECOMMENDATION:${JSON.stringify(cleanRec)}-->`
            : `<!--RECOMMENDATION:${JSON.stringify(cleanRec)}-->`;
    }
    return cleanComplaint;
}

function unpackRecommendation(order) {
    if (!order) return { description: '', recommendation: null };
    const rawComplaint = order.complaint || '';
    let recommendation = order.recommendation || null;

    if (!recommendation) {
        const match = rawComplaint.match(RECOMMENDATION_TAG_REGEX);
        if (match && match[1]) {
            try {
                recommendation = JSON.parse(match[1]);
            } catch {
                recommendation = match[1];
            }
        }
    }

    const description = rawComplaint.replace(RECOMMENDATION_TAG_REGEX, '').trim();
    return { description, recommendation };
}

function isMissingColumnError(err, col) {
    const msg = String(err?.message || err?.details || '');
    return err?.code === '42703' || err?.code === 'PGRST204' || msg.includes(`'${col}'`) || msg.includes(`"${col}"`);
}

// GET /job-orders
router.get('/', async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('job_orders')
            .select(`
                *,
                vehicle:vehicles(*, customer:customers(*)),
                service_advisor:users!job_orders_service_advisor_id_fkey(id, name, email),
                mechanic:users!job_orders_mechanic_id_fkey(id, name, email)
            `)
            .is('deleted_at', null)
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Transform to match frontend expected format
        const transformed = (data || []).map(order => {
            const { description, recommendation } = unpackRecommendation(order);
            return {
                id: order.id,
                order_number: order.job_order_number,
                status: order.status,
                description,
                diagnosis: order.diagnosis,
                repair_action: order.repair_action,
                recommendation,
                promised_at: order.estimated_completion,
                estimated_cost: order.estimated_cost,
                actual_cost: order.actual_cost,
                customer: order.vehicle?.customer || null,
                vehicle: order.vehicle ? {
                    id: order.vehicle.id,
                    plate_number: order.vehicle.plate_number,
                    brand: order.vehicle.brand,
                    model: order.vehicle.model,
                    year: order.vehicle.year
                } : null,
                advisor: order.service_advisor,
                mechanic: order.mechanic,
                created_at: order.created_at
            };
        });

        res.json({ data: transformed });
    } catch (err) {
        res.status(500).json({ message: 'Failed to fetch job orders', error: err.message });
    }
});

// POST /job-orders
router.post('/', async (req, res) => {
    try {
        const { vehicle_id, description, recommendation, promised_at, estimated_cost } = req.body;

        if (!vehicle_id || !description) {
            return res.status(422).json({ message: 'Vehicle and description are required' });
        }

        const jobOrderNumber = 'JO-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const selectClause = `
            *,
            vehicle:vehicles(*, customer:customers(*)),
            service_advisor:users!job_orders_service_advisor_id_fkey(id, name, email)
        `;

        const payload = {
            job_order_number: jobOrderNumber,
            vehicle_id: parseInt(vehicle_id),
            service_advisor_id: req.user.id,
            complaint: description,
            recommendation: recommendation || null,
            status: 'pending',
            estimated_completion: promised_at || null,
            estimated_cost: estimated_cost || 0
        };

        let { data, error } = await supabase
            .from('job_orders')
            .insert(payload)
            .select(selectClause)
            .single();

        if (error && isMissingColumnError(error, 'recommendation')) {
            const fallbackPayload = {
                ...payload,
                complaint: packRecommendationIntoComplaint(description, recommendation)
            };
            delete fallbackPayload.recommendation;
            ({ data, error } = await supabase
                .from('job_orders')
                .insert(fallbackPayload)
                .select(selectClause)
                .single());
        }

        if (error) throw error;

        const unpacked = unpackRecommendation(data);

        res.status(201).json({
            data: {
                id: data.id,
                order_number: data.job_order_number,
                status: data.status,
                description: unpacked.description,
                recommendation: unpacked.recommendation,
                estimated_cost: data.estimated_cost,
                actual_cost: data.actual_cost,
                customer: data.vehicle?.customer || null,
                vehicle: data.vehicle,
                advisor: data.service_advisor,
                created_at: data.created_at
            }
        });
    } catch (err) {
        res.status(500).json({ message: 'Failed to create job order', error: err.message });
    }
});

// GET /job-orders/:id
router.get('/:id', async (req, res) => {
    try {
        const { data: order, error } = await supabase
            .from('job_orders')
            .select(`
                *,
                vehicle:vehicles(*, customer:customers(*)),
                service_advisor:users!job_orders_service_advisor_id_fkey(id, name, email),
                mechanic:users!job_orders_mechanic_id_fkey(id, name, email)
            `)
            .eq('id', req.params.id)
            .is('deleted_at', null)
            .single();

        if (error) return res.status(404).json({ message: 'Job order not found' });

        const { description, recommendation } = unpackRecommendation(order);

        res.json({
            data: {
                id: order.id,
                order_number: order.job_order_number,
                status: order.status,
                description,
                diagnosis: order.diagnosis,
                repair_action: order.repair_action,
                recommendation,
                promised_at: order.estimated_completion,
                estimated_cost: order.estimated_cost,
                actual_cost: order.actual_cost,
                customer: order.vehicle?.customer || null,
                vehicle: order.vehicle,
                advisor: order.service_advisor,
                mechanic: order.mechanic,
                created_at: order.created_at
            }
        });
    } catch (err) {
        res.status(500).json({ message: 'Failed to fetch job order', error: err.message });
    }
});

// PATCH /job-orders/:id
router.patch('/:id', async (req, res) => {
    try {
        const { data: existingOrder, error: existingErr } = await supabase
            .from('job_orders')
            .select('id, status, estimated_completion, complaint')
            .eq('id', req.params.id)
            .single();

        if (existingErr || !existingOrder) {
            return res.status(404).json({ message: 'Job order not found' });
        }

        const isReleased = existingOrder.status === 'released';
        const normalizeDate = (v) => {
            if (!v) return '';
            const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})/);
            return m ? m[1] : String(v).trim();
        };

        if (isReleased) {
            if (req.body.status !== undefined && req.body.status !== 'released') {
                return res.status(422).json({ message: 'Status cannot be changed once the job order is released.' });
            }
            if (
                req.body.promised_at !== undefined &&
                normalizeDate(req.body.promised_at) !== normalizeDate(existingOrder.estimated_completion)
            ) {
                return res.status(422).json({ message: 'Promised delivery date is locked once the job order is released.' });
            }
        }

        const updates = {};
        
        if (!isReleased && req.body.status) updates.status = req.body.status;
        if (req.body.description) updates.complaint = req.body.description;
        if (req.body.diagnosis !== undefined) updates.diagnosis = req.body.diagnosis || null;
        if (req.body.repair_action !== undefined) updates.repair_action = req.body.repair_action || null;
        if (req.body.recommendation !== undefined) updates.recommendation = req.body.recommendation || null;
        if (!isReleased && req.body.promised_at !== undefined) updates.estimated_completion = req.body.promised_at || null;
        if (req.body.estimated_cost !== undefined) updates.estimated_cost = req.body.estimated_cost || 0;
        if (req.body.actual_cost !== undefined) updates.actual_cost = req.body.actual_cost || 0;
        
        updates.updated_at = new Date();

        const selectClause = `
            *,
            vehicle:vehicles(*, customer:customers(*)),
            service_advisor:users!job_orders_service_advisor_id_fkey(id, name, email)
        `;

        let { data, error } = await supabase
            .from('job_orders')
            .update(updates)
            .eq('id', req.params.id)
            .select(selectClause)
            .single();

        if (error && isMissingColumnError(error, 'recommendation')) {
            const fallbackUpdates = { ...updates };
            delete fallbackUpdates.recommendation;
            if (req.body.recommendation !== undefined) {
                let baseComplaint = req.body.description;
                if (baseComplaint === undefined) {
                    const { data: existing } = await supabase
                        .from('job_orders')
                        .select('complaint')
                        .eq('id', req.params.id)
                        .single();
                    baseComplaint = existing?.complaint || '';
                }
                fallbackUpdates.complaint = packRecommendationIntoComplaint(baseComplaint, req.body.recommendation);
            }
            ({ data, error } = await supabase
                .from('job_orders')
                .update(fallbackUpdates)
                .eq('id', req.params.id)
                .select(selectClause)
                .single());
        }

        if (error) throw error;

        // Deduct inventory for Required items ONLY when status transitions to 'released'
        if (existingOrder.status !== 'released' && data.status === 'released') {
            await adjustJobOrderInventoryStock(req.params.id, 'deduct');
        } else if (existingOrder.status === 'released' && data.status === 'cancelled') {
            await adjustJobOrderInventoryStock(req.params.id, 'restore');
        }

        const unpacked = unpackRecommendation(data);

        res.json({
            data: {
                id: data.id,
                order_number: data.job_order_number,
                status: data.status,
                description: unpacked.description,
                diagnosis: data.diagnosis,
                repair_action: data.repair_action,
                recommendation: unpacked.recommendation,
                promised_at: data.estimated_completion,
                estimated_cost: data.estimated_cost,
                actual_cost: data.actual_cost,
                customer: data.vehicle?.customer || null,
                vehicle: data.vehicle,
                advisor: data.service_advisor,
                created_at: data.created_at
            }
        });
    } catch (err) {
        res.status(500).json({ message: 'Failed to update job order', error: err.message });
    }
});

// POST /job-orders/:id/cancel
router.post('/:id/cancel', async (req, res) => {
    try {
        const { data: existingOrder, error: fetchErr } = await supabase
            .from('job_orders')
            .select('*')
            .eq('id', req.params.id)
            .single();

        if (fetchErr || !existingOrder) {
            return res.status(404).json({ message: 'Job order not found' });
        }

        if (existingOrder.status !== 'pending') {
            return res.status(422).json({ message: 'Only pending job orders can be cancelled.' });
        }

        const cancelUpdates = {
            status: 'cancelled',
            updated_at: new Date()
        };
        if (req.body.reason) cancelUpdates.cancellation_reason = req.body.reason;
        cancelUpdates.cancelled_at = new Date();

        let { data, error } = await supabase
            .from('job_orders')
            .update(cancelUpdates)
            .eq('id', req.params.id)
            .select('*')
            .single();

        if (error && (isMissingColumnError(error, 'cancellation_reason') || isMissingColumnError(error, 'cancelled_at'))) {
            ({ data, error } = await supabase
                .from('job_orders')
                .update({ status: 'cancelled', updated_at: new Date() })
                .eq('id', req.params.id)
                .select('*')
                .single());
        }

        if (error) throw error;
        res.json({ data });
    } catch (err) {
        res.status(500).json({ message: 'Failed to cancel job order', error: err.message });
    }
});

// PUT /job-orders/:id (alias for PATCH)
router.put('/:id', async (req, res) => {
    req.method = 'PATCH';
    router.handle(req, res);
});

// DELETE /job-orders/:id
router.delete('/:id', async (req, res) => {
    try {
        const { data: existingOrder } = await supabase
            .from('job_orders')
            .select('status')
            .eq('id', req.params.id)
            .single();

        if (existingOrder && existingOrder.status === 'released') {
            await adjustJobOrderInventoryStock(req.params.id, 'restore');
        }

        const { error } = await supabase
            .from('job_orders')
            .update({ deleted_at: new Date() })
            .eq('id', req.params.id);

        if (error) throw error;

        res.status(204).send();
    } catch (err) {
        res.status(500).json({ message: 'Failed to delete job order', error: err.message });
    }
});

const CONDITION_TAG_REGEX = /\n?<!--CONDITION:(.*?)-->/s;
const CATEGORY_TAG_REGEX = /\n?<!--CATEGORY:(.*?)-->/s;

function packItemMetaIntoDescription(description, { condition, category }) {
    let cleanDesc = (description || '')
        .replace(CONDITION_TAG_REGEX, '')
        .replace(CATEGORY_TAG_REGEX, '')
        .trim();
    const cleanCond = (condition || '').trim();
    const cleanCat = (category || '').trim();
    if (cleanCond) {
        cleanDesc += `<!--CONDITION:${JSON.stringify(cleanCond)}-->`;
    }
    if (cleanCat) {
        cleanDesc += `<!--CATEGORY:${JSON.stringify(cleanCat)}-->`;
    }
    return cleanDesc;
}

function unpackItemMeta(item) {
    if (!item) return item;
    const rawDesc = item.description || '';
    let condition = item.condition || null;
    let category = item.category || null;

    if (!condition) {
        const match = rawDesc.match(CONDITION_TAG_REGEX);
        if (match && match[1]) {
            try {
                condition = JSON.parse(match[1]);
            } catch {
                condition = match[1];
            }
        }
    }
    if (!category) {
        const match = rawDesc.match(CATEGORY_TAG_REGEX);
        if (match && match[1]) {
            try {
                category = JSON.parse(match[1]);
            } catch {
                category = match[1];
            }
        }
    }
    return {
        ...item,
        description: rawDesc.replace(CONDITION_TAG_REGEX, '').replace(CATEGORY_TAG_REGEX, '').trim(),
        condition,
        category
    };
}

// GET /job-orders/:id/items
router.get('/:id/items', async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('job_order_items')
            .select('*')
            .eq('job_order_id', req.params.id)
            .order('created_at', { ascending: true });

        if (error) throw error;
        res.json({ data: (data || []).map(unpackItemMeta) });
    } catch (err) {
        res.status(500).json({ message: 'Failed to fetch items', error: err.message });
    }
});

function isRequiredCategory(category) {
    return String(category || '').trim().toLowerCase() === 'required';
}

function isRecommendationCategory(category) {
    return String(category || '').trim().toLowerCase() === 'recommendation';
}

function stripIncludedSuffix(description) {
    return String(description || '').replace(/\s*[(\[]Included with .+[)\]]\s*$/i, '').trim();
}

function isChildInclusionDescription(description) {
    const lower = String(description || '').toLowerCase();
    return lower.includes('(included with ') || lower.includes('[included with ');
}

function getParentNameFromChildDescription(description) {
    const m = String(description || '').match(/[(\[]Included with (.+)[)\]]\s*$/i);
    return m ? m[1].trim().toLowerCase() : null;
}

async function resolveInventoryId(explicitId, description) {
    if (explicitId) return parseInt(explicitId, 10) || null;
    const cleanName = stripIncludedSuffix(description).toLowerCase();
    if (!cleanName) return null;

    const { data: invList } = await supabase
        .from('inventories')
        .select('id, name, part_number')
        .is('deleted_at', null);

    const match = (invList || []).find(
        (inv) =>
            String(inv.name || '').trim().toLowerCase() === cleanName ||
            String(inv.part_number || '').trim().toLowerCase() === cleanName
    );
    return match ? match.id : null;
}

async function getIncludedChildItemsForOrder(jobOrderId, parentItem) {
    const { data: allItems } = await supabase
        .from('job_order_items')
        .select('*')
        .eq('job_order_id', jobOrderId);

    const parentClean = String(parentItem.description || '').trim().toLowerCase();
    return (allItems || [])
        .map(unpackItemMeta)
        .filter((i) => {
            if (String(i.id) === String(parentItem.id)) return false;
            const d = String(i.description || '').toLowerCase();
            return d.includes(`(included with ${parentClean})`) || d.includes(`[included with ${parentClean}]`);
        });
}

async function isItemEffectivelyRequired(item) {
    if (isRequiredCategory(item.category)) return true;
    const parentName = getParentNameFromChildDescription(item.description);
    if (!parentName) return false;

    const { data: siblings } = await supabase
        .from('job_order_items')
        .select('*')
        .eq('job_order_id', item.job_order_id);

    const parent = (siblings || [])
        .map(unpackItemMeta)
        .find((s) => String(s.id) !== String(item.id) && String(s.description || '').trim().toLowerCase() === parentName);

    return !!(parent && isRequiredCategory(parent.category));
}

async function isItemEffectivelyRecommendation(item) {
    if (isRecommendationCategory(item.category)) return true;
    const parentName = getParentNameFromChildDescription(item.description);
    if (!parentName) return false;

    const { data: siblings } = await supabase
        .from('job_order_items')
        .select('*')
        .eq('job_order_id', item.job_order_id);

    const parent = (siblings || [])
        .map(unpackItemMeta)
        .find((s) => String(s.id) !== String(item.id) && String(s.description || '').trim().toLowerCase() === parentName);

    return !!(parent && isRecommendationCategory(parent.category));
}

async function adjustStockQuantity(inventoryId, delta, jobOrderId, notes) {
    if (!inventoryId || !delta) return;
    const { data: inv } = await supabase
        .from('inventories')
        .select('stock_quantity')
        .eq('id', inventoryId)
        .single();
    if (!inv) return;

    const currentStock = parseInt(inv.stock_quantity, 10) || 0;
    const newStock = currentStock + delta;

    await supabase
        .from('inventories')
        .update({ stock_quantity: newStock })
        .eq('id', inventoryId);

    try {
        await supabase
            .from('stock_movements')
            .insert({
                inventory_id: inventoryId,
                transaction_type: delta < 0 ? 'OUT' : 'IN',
                quantity: Math.abs(delta),
                reference_id: String(jobOrderId),
                reference_type: delta < 0 ? 'JobOrder' : 'JobOrderReturn',
                balance_after: newStock,
                notes: notes || (delta < 0 ? `Used in Job Order #${jobOrderId}` : `Returned from Job Order #${jobOrderId}`)
            });
    } catch {
        // Ignore if stock_movements table is unavailable
    }
}

async function adjustStockForItem(item, direction, includeCatalogInclusions = true, overrideQty = null) {
    const effectiveQty = overrideQty !== null ? parseFloat(overrideQty) || 0 : parseFloat(item.quantity) || 0;
    const qty = Math.max(0, Math.round(effectiveQty));
    const sign = direction === 'deduct' ? -1 : 1;
    const invId = await resolveInventoryId(item.inventory_id, item.description);

    if (invId && qty > 0) {
        if (!item.inventory_id) {
            await supabase
                .from('job_order_items')
                .update({ inventory_id: invId })
                .eq('id', item.id);
        }
        await adjustStockQuantity(invId, sign * qty, item.job_order_id);
    }

    if (includeCatalogInclusions && !isChildInclusionDescription(item.description) && effectiveQty > 0) {
        const cleanDesc = String(item.description || '').trim().toLowerCase();
        const { data: services } = await supabase
            .from('services')
            .select('name, description, inclusions')
            .is('deleted_at', null);

        const srv = (services || []).find((s) => String(s.name || '').trim().toLowerCase() === cleanDesc);
        if (srv) {
            let incs = srv.inclusions;
            if (typeof incs === 'string') {
                try { incs = JSON.parse(incs); } catch { incs = []; }
            }
            if (!Array.isArray(incs) || incs.length === 0) {
                const match = String(srv.description || '').match(/\n?<!--INCLUSIONS:(.*?)-->/s);
                if (match && match[1]) {
                    try { incs = JSON.parse(match[1]); } catch { incs = []; }
                }
            }
            if (Array.isArray(incs)) {
                for (const inc of incs) {
                    const incInvId = await resolveInventoryId(inc.inventory_id || null, inc.name || '');
                    const incQty = Math.max(0, Math.round((parseFloat(inc.quantity) || 1) * effectiveQty));
                    if (incInvId && incQty > 0) {
                        await adjustStockQuantity(incInvId, sign * incQty, item.job_order_id);
                    }
                }
            }
        }
    }
}

async function adjustJobOrderInventoryStock(jobOrderId, direction) {
    const { data: rawItems } = await supabase
        .from('job_order_items')
        .select('*')
        .eq('job_order_id', jobOrderId);

    const items = (rawItems || []).map(unpackItemMeta);
    for (const item of items) {
        if (!(await isItemEffectivelyRequired(item))) continue;
        const children = await getIncludedChildItemsForOrder(jobOrderId, item);
        await adjustStockForItem(item, direction, children.length === 0);
    }
}

// POST /job-orders/:id/items
router.post('/:id/items', async (req, res) => {
    try {
        const {
            item_type,
            description,
            condition,
            category,
            parent_category,
            has_child_inclusions,
            quantity,
            unit_price,
            inventory_id
        } = req.body;
        const totalPrice = parseFloat(quantity) * parseFloat(unit_price);

        const { data: jobOrder } = await supabase
            .from('job_orders')
            .select('id, status, payment_status')
            .eq('id', req.params.id)
            .single();

        if (jobOrder && jobOrder.payment_status === 'paid') {
            return res.status(422).json({ message: 'Cannot add items to a paid job order.' });
        }

        const resolvedInventoryId = await resolveInventoryId(inventory_id, description);

        const itemPayload = {
            job_order_id: req.params.id,
            inventory_id: resolvedInventoryId,
            item_type,
            description,
            condition: condition || null,
            category: category || null,
            quantity,
            unit_price,
            total_price: totalPrice
        };

        let { data: item, error } = await supabase
            .from('job_order_items')
            .insert(itemPayload)
            .select()
            .single();

        if (error && (isMissingColumnError(error, 'condition') || isMissingColumnError(error, 'category'))) {
            const fallbackPayload = {
                ...itemPayload,
                description: packItemMetaIntoDescription(description, { condition, category })
            };
            delete fallbackPayload.condition;
            delete fallbackPayload.category;
            ({ data: item, error } = await supabase
                .from('job_order_items')
                .insert(fallbackPayload)
                .select()
                .single());
        }

        if (error) throw error;

        const unpackedItem = unpackItemMeta(item);

        // Inventory is deducted ONLY when the job order is already released and the item is Required.
        // For non-released orders, deduction happens once the job order status becomes 'released'.
        if (jobOrder && jobOrder.status === 'released') {
            const isReq =
                isRequiredCategory(category) ||
                isRequiredCategory(parent_category) ||
                (await isItemEffectivelyRequired(unpackedItem));

            if (isReq) {
                await adjustStockForItem(unpackedItem, 'deduct', !has_child_inclusions);
            }
        }

        // Update actual_cost in job_orders
        const { data: allItems } = await supabase
            .from('job_order_items')
            .select('total_price')
            .eq('job_order_id', req.params.id);
        
        const totalActualCost = (allItems || []).reduce((sum, i) => sum + parseFloat(i.total_price), 0);
        
        await supabase
            .from('job_orders')
            .update({ actual_cost: totalActualCost })
            .eq('id', req.params.id);

        res.status(201).json({ data: unpackedItem });
    } catch (err) {
        res.status(500).json({ message: 'Failed to add item', error: err.message });
    }
});

// PATCH /job-orders/items/:itemId
router.patch('/items/:itemId', async (req, res) => {
    try {
        const { data: existingBefore } = await supabase
            .from('job_order_items')
            .select('*')
            .eq('id', req.params.itemId)
            .single();

        if (!existingBefore) return res.status(404).json({ message: 'Item not found' });
        const beforeMeta = unpackItemMeta(existingBefore);

        const { data: jobOrder } = await supabase
            .from('job_orders')
            .select('id, status, payment_status')
            .eq('id', beforeMeta.job_order_id)
            .single();

        const updates = {};
        let parsedQty = null;
        if (req.body.condition !== undefined) updates.condition = req.body.condition || null;
        if (req.body.category !== undefined) updates.category = req.body.category || null;
        if (req.body.quantity !== undefined) {
            if (jobOrder && jobOrder.payment_status === 'paid') {
                return res.status(422).json({ message: 'Cannot edit item quantity on a paid job order.' });
            }
            parsedQty = parseFloat(req.body.quantity);
            if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
                return res.status(422).json({ message: 'Quantity must be greater than 0.' });
            }
            updates.quantity = parsedQty;
            updates.total_price = Number((parsedQty * (parseFloat(existingBefore.unit_price) || 0)).toFixed(2));
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ message: 'No fields to update' });
        }

        const wasRequired = await isItemEffectivelyRequired(beforeMeta);
        const oldQty = parseFloat(beforeMeta.quantity) || 0;

        let { data: item, error } = await supabase
            .from('job_order_items')
            .update(updates)
            .eq('id', req.params.itemId)
            .select()
            .single();

        if (error && (isMissingColumnError(error, 'condition') || isMissingColumnError(error, 'category'))) {
            const nextMeta = {
                condition: req.body.condition !== undefined ? (req.body.condition || null) : beforeMeta.condition,
                category: req.body.category !== undefined ? (req.body.category || null) : beforeMeta.category
            };
            const fallbackUpdate = {
                description: packItemMetaIntoDescription(beforeMeta.description, nextMeta)
            };
            if (updates.quantity !== undefined) {
                fallbackUpdate.quantity = updates.quantity;
                fallbackUpdate.total_price = updates.total_price;
            }

            ({ data: item, error } = await supabase
                .from('job_order_items')
                .update(fallbackUpdate)
                .eq('id', req.params.itemId)
                .select()
                .single());
        }

        if (error) throw error;
        const unpackedAfter = unpackItemMeta(item);

        // Update actual_cost in job_orders whenever quantity changed
        if (req.body.quantity !== undefined) {
            const { data: allItems } = await supabase
                .from('job_order_items')
                .select('total_price')
                .eq('job_order_id', unpackedAfter.job_order_id);

            const totalActualCost = (allItems || []).reduce((sum, i) => sum + (parseFloat(i.total_price) || 0), 0);
            await supabase
                .from('job_orders')
                .update({ actual_cost: totalActualCost })
                .eq('id', unpackedAfter.job_order_id);
        }

        // Reconcile inventory ONLY if the job order is already released
        if (jobOrder && jobOrder.status === 'released' && (req.body.category !== undefined || req.body.quantity !== undefined)) {
            const isNowRequired = await isItemEffectivelyRequired(unpackedAfter);
            const newQty = parseFloat(unpackedAfter.quantity) || 0;
            const childItems = await getIncludedChildItemsForOrder(unpackedAfter.job_order_id, unpackedAfter);

            if (!wasRequired && isNowRequired) {
                await adjustStockForItem(unpackedAfter, 'deduct', childItems.length === 0, newQty);
                for (const child of childItems) {
                    await adjustStockForItem(child, 'deduct', false);
                }
            } else if (wasRequired && !isNowRequired) {
                await adjustStockForItem(unpackedAfter, 'restore', childItems.length === 0, oldQty);
                for (const child of childItems) {
                    await adjustStockForItem(child, 'restore', false);
                }
            } else if (wasRequired && isNowRequired && oldQty !== newQty) {
                const delta = newQty - oldQty;
                if (delta > 0) {
                    await adjustStockForItem(unpackedAfter, 'deduct', childItems.length === 0, delta);
                } else if (delta < 0) {
                    await adjustStockForItem(unpackedAfter, 'restore', childItems.length === 0, Math.abs(delta));
                }
            }
        }

        res.json({ data: unpackedAfter });
    } catch (err) {
        res.status(500).json({ message: 'Failed to update item', error: err.message });
    }
});

// DELETE /job-orders/items/:itemId
router.delete('/items/:itemId', async (req, res) => {
    try {
        const { data: rawItem } = await supabase
            .from('job_order_items')
            .select('*')
            .eq('id', req.params.itemId)
            .single();

        if (!rawItem) return res.status(404).json({ message: 'Item not found' });
        const item = unpackItemMeta(rawItem);

        const { data: jobOrder } = await supabase
            .from('job_orders')
            .select('status, payment_status')
            .eq('id', item.job_order_id)
            .single();

        if (jobOrder && jobOrder.payment_status === 'paid') {
            return res.status(422).json({ message: 'Cannot remove items from a paid job order.' });
        }

        // Only restore stock if the job order was released (when Required items were deducted)
        const shouldRestoreStock = !!(jobOrder && jobOrder.status === 'released') && (await isItemEffectivelyRequired(item));
        const includedChildItems = await getIncludedChildItemsForOrder(item.job_order_id, item);

        // 1. Restore parent item stock (and catalog inclusions only if no separate child rows exist)
        if (shouldRestoreStock) {
            await adjustStockForItem(item, 'restore', includedChildItems.length === 0);
        }

        // 2. Cascade delete child inclusion rows & restore their stock if applicable
        for (const child of includedChildItems) {
            if (shouldRestoreStock) {
                await adjustStockForItem(child, 'restore', false);
            }
            await supabase.from('job_order_items').delete().eq('id', child.id);
        }

        const { error } = await supabase
            .from('job_order_items')
            .delete()
            .eq('id', req.params.itemId);

        if (error) throw error;

        // 3. Update actual_cost in job_orders
        const { data: allItems } = await supabase
            .from('job_order_items')
            .select('total_price')
            .eq('job_order_id', item.job_order_id);
        
        const totalActualCost = (allItems || []).reduce((sum, i) => sum + parseFloat(i.total_price), 0);
        
        await supabase
            .from('job_orders')
            .update({ actual_cost: totalActualCost })
            .eq('id', item.job_order_id);

        res.status(204).send();
    } catch (err) {
        res.status(500).json({ message: 'Failed to delete item', error: err.message });
    }
});

module.exports = router;
