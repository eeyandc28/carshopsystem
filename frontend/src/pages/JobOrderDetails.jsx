import { useState, useEffect, useRef, Fragment } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../services/api';
import {
    ArrowLeftIcon,
    ClipboardDocumentListIcon,
    TruckIcon,
    UserIcon,
    CalendarIcon,
    CurrencyDollarIcon,
    ClockIcon,
    WrenchIcon,
    DocumentTextIcon,
    PlusIcon,
    TrashIcon,
    XMarkIcon,
    PrinterIcon,
    XCircleIcon,
    ChevronUpDownIcon,
    MagnifyingGlassIcon,
    SparklesIcon,
    CheckCircleIcon,
    BanknotesIcon,
    LockClosedIcon
} from '@heroicons/react/24/outline';

const CONDITION_OPTIONS = [
    'Good',
    'Fair',
    'Worn',
    'Damaged',
    'For Replacement',
    'Needs Repair',
    'Urgent',
    'New',
    'Used'
];

const CATEGORY_OPTIONS = [
    'Required',
    'Recommendation'
];

const statusSteps = [
    { id: 'pending', label: 'Pending' },
    { id: 'diagnosing', label: 'Diagnosing' },
    { id: 'waiting_for_parts', label: 'Waiting for Parts' },
    { id: 'in_progress', label: 'In Progress' },
    { id: 'completed', label: 'Completed' },
    { id: 'released', label: 'Released' }
];

const JobOrderDetails = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const [order, setOrder] = useState(null);
    const [orderItems, setOrderItems] = useState([]);
    const [inventory, setInventory] = useState([]);
    const [itemTypes, setItemTypes] = useState([]);
    const [servicesList, setServicesList] = useState([]);
    const [loading, setLoading] = useState(true);
    const [updating, setUpdating] = useState(false);
    const [showCancelModal, setShowCancelModal] = useState(false);
    const [cancelReasonCategory, setCancelReasonCategory] = useState('Customer Request / Decided Not to Proceed');
    const [cancelReason, setCancelReason] = useState('Customer Request / Decided Not to Proceed');
    const [cancelling, setCancelling] = useState(false);
    const [itemToDelete, setItemToDelete] = useState(null);
    const [deletingItem, setDeletingItem] = useState(false);
    const [newItem, setNewItem] = useState({
        item_type: '',
        inventory_id: '',
        service_id: '',
        description: '',
        condition: '',
        category: '',
        quantity: 1,
        unit_price: 0
    });
    const [savingConditionId, setSavingConditionId] = useState(null);
    const [savingCategoryId, setSavingCategoryId] = useState(null);
    const [savingQtyId, setSavingQtyId] = useState(null);
    const [qtyDrafts, setQtyDrafts] = useState({});
    const [descSearch, setDescSearch] = useState('');
    const [isDescOpen, setIsDescOpen] = useState(false);
    const [selectedServiceInclusions, setSelectedServiceInclusions] = useState([]);
    const [includePackageItems, setIncludePackageItems] = useState(true);
    const descDropdownRef = useRef(null);
    const isOrderPaid = order?.payment_status === 'paid';
    const isOrderReleased = order?.status === 'released';

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (descDropdownRef.current && !descDropdownRef.current.contains(event.target)) {
                setIsDescOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        fetchOrderDetails();
        fetchOrderItems();
        fetchInventory();
        fetchItemTypes();
        fetchServices();
    }, [id]);

    const fetchOrderDetails = async () => {
        try {
            const response = await api.get(`/job-orders/${id}`);
            setOrder(response.data.data);
        } catch (error) {
            console.error('Failed to fetch job order details', error);
        } finally {
            setLoading(false);
        }
    };

    const fetchOrderItems = async () => {
        try {
            const response = await api.get(`/job-orders/${id}/items`);
            setOrderItems(response.data.data);
        } catch (error) {
            console.error('Failed to fetch items', error);
        }
    };

    const fetchInventory = async () => {
        try {
            const response = await api.get('/inventory');
            setInventory(response.data.data);
        } catch (error) {
            console.error('Failed to fetch inventory', error);
        }
    };

    const fetchItemTypes = async () => {
        try {
            const res = await api.get('/inventory-types');
            setItemTypes(res.data.data || []);
        } catch (error) {
            console.error('Failed to fetch item types', error);
        }
    };

    const fetchServices = async () => {
        try {
            const res = await api.get('/services?active_only=true');
            setServicesList(res.data.data || []);
        } catch (error) {
            console.error('Failed to fetch services', error);
        }
    };

    const selectItem = (kind, item) => {
        if (kind === 'inv') {
            const cost = parseFloat(item.unit_price) || 0;
            const markup = parseFloat(item.markup_rate) || 0;
            const sellingPrice = item.selling_price !== undefined && item.selling_price !== null
                ? parseFloat(item.selling_price)
                : Number((cost * (1 + markup / 100)).toFixed(2));

            let incs = [];
            if (Array.isArray(item.inclusions)) {
                incs = item.inclusions;
            } else if (typeof item.inclusions === 'string') {
                try {
                    incs = JSON.parse(item.inclusions);
                } catch {
                    incs = [];
                }
            }

            setSelectedServiceInclusions(incs);
            setIncludePackageItems(incs.length > 0);

            setNewItem(prev => ({
                ...prev,
                inventory_id: item.id,
                service_id: '',
                description: item.name,
                unit_price: sellingPrice
            }));
            setDescSearch(item.name);
        } else if (kind === 'srv') {
            let incs = [];
            if (Array.isArray(item.inclusions)) {
                incs = item.inclusions;
            } else if (typeof item.inclusions === 'string') {
                try {
                    incs = JSON.parse(item.inclusions);
                } catch {
                    incs = [];
                }
            }

            setSelectedServiceInclusions(incs);
            setIncludePackageItems(incs.length > 0);

            setNewItem(prev => ({
                ...prev,
                inventory_id: '',
                service_id: item.id,
                description: item.name,
                unit_price: parseFloat(item.price) || 0
            }));
            setDescSearch(item.name);
        }
        setIsDescOpen(false);
    };

    const addItem = async (e) => {
        if (e && e.preventDefault) e.preventDefault();
        if (isOrderPaid) {
            alert('Cannot add items to a paid job order.');
            return;
        }
        if (updating || !newItem.description) return;
        setUpdating(true);
        try {
            const hasChildInclusions = includePackageItems && selectedServiceInclusions.length > 0;
            await api.post(`/job-orders/${id}/items`, {
                ...newItem,
                has_child_inclusions: hasChildInclusions
            });

            // If service inclusions are selected, automatically append them as line items (covered by service price, ₱0.00 charge)
            if (hasChildInclusions) {
                for (const inc of selectedServiceInclusions) {
                    await api.post(`/job-orders/${id}/items`, {
                        item_type: inc.item_type || 'part',
                        inventory_id: inc.inventory_id || null,
                        service_id: newItem.service_id || null,
                        description: `${inc.name} (Included with ${newItem.description})`,
                        parent_category: newItem.category || null,
                        quantity: parseFloat(inc.quantity) || 1,
                        unit_price: 0
                    });
                }
            }

            setNewItem({
                item_type: '',
                inventory_id: '',
                service_id: '',
                description: '',
                condition: '',
                category: '',
                quantity: 1,
                unit_price: 0
            });
            setSelectedServiceInclusions([]);
            setIncludePackageItems(true);
            setDescSearch('');
            setIsDescOpen(false);
            fetchOrderItems();
            fetchOrderDetails();
            fetchInventory();
        } catch (error) {
            alert('Failed to add item');
        } finally {
            setUpdating(false);
        }
    };

    const saveItemCondition = async (item, value) => {
        const trimmed = (value || '').trim();
        const prevValue = item.condition || null;
        if (trimmed === (prevValue || '').trim()) return;

        // Optimistically update UI immediately
        setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, condition: trimmed || null } : i));
        setSavingConditionId(item.id);
        try {
            const res = await api.patch(`/job-orders/items/${item.id}`, { condition: trimmed || null });
            const updated = res.data?.data;
            setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, condition: updated ? updated.condition : (trimmed || null) } : i));
        } catch (error) {
            console.error('Failed to update item condition', error);
            // Revert on failure
            setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, condition: prevValue } : i));
            alert(error.response?.data?.message || 'Failed to save condition');
        } finally {
            setSavingConditionId(null);
        }
    };

    const saveItemCategory = async (item, value) => {
        const trimmed = (value || '').trim();
        const prevValue = item.category || null;
        if (trimmed === (prevValue || '').trim()) return;

        setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, category: trimmed || null } : i));
        setSavingCategoryId(item.id);
        try {
            const res = await api.patch(`/job-orders/items/${item.id}`, { category: trimmed || null });
            const updated = res.data?.data;
            setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, category: updated ? updated.category : (trimmed || null) } : i));
            fetchInventory();
        } catch (error) {
            console.error('Failed to update item category', error);
            setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, category: prevValue } : i));
            alert(error.response?.data?.message || 'Failed to save category');
        } finally {
            setSavingCategoryId(null);
        }
    };

    const saveItemQuantity = async (item, rawValue) => {
        const str = String(rawValue ?? '').trim();
        const clearDraft = () => setQtyDrafts(prev => {
            const next = { ...prev };
            delete next[item.id];
            return next;
        });

        const parsed = parseFloat(str);
        const prevQty = parseFloat(item.quantity) || 1;
        if (!Number.isFinite(parsed) || parsed <= 0) {
            clearDraft();
            return;
        }
        if (parsed === prevQty) {
            clearDraft();
            return;
        }

        const nextTotal = Number((parsed * (parseFloat(item.unit_price) || 0)).toFixed(2));
        setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, quantity: parsed, total_price: nextTotal } : i));
        setSavingQtyId(item.id);
        try {
            const res = await api.patch(`/job-orders/items/${item.id}`, { quantity: parsed });
            const updated = res.data?.data;
            setOrderItems(prev => prev.map(i => i.id === item.id ? {
                ...i,
                quantity: updated ? updated.quantity : parsed,
                total_price: updated ? updated.total_price : nextTotal
            } : i));
            clearDraft();
            fetchOrderDetails();
            fetchInventory();
        } catch (error) {
            console.error('Failed to update item quantity', error);
            setOrderItems(prev => prev.map(i => i.id === item.id ? { ...i, quantity: item.quantity, total_price: item.total_price } : i));
            clearDraft();
            alert(error.response?.data?.message || 'Failed to save quantity');
        } finally {
            setSavingQtyId(null);
        }
    };

    const deleteItem = (item) => {
        if (isOrderPaid) {
            alert('Cannot remove items from a paid job order.');
            return;
        }
        setItemToDelete(item);
    };

    const confirmDeleteItem = async () => {
        if (!itemToDelete) return;
        setDeletingItem(true);
        try {
            await api.delete(`/job-orders/items/${itemToDelete.id}`);
            setItemToDelete(null);
            fetchOrderItems();
            fetchOrderDetails();
            fetchInventory();
        } catch (error) {
            console.error('Failed to delete item', error);
            alert(error.response?.data?.message || 'Failed to delete item');
        } finally {
            setDeletingItem(false);
        }
    };

    const updateStatus = async (newStatus) => {
        if (order?.status === 'released') {
            alert('Status cannot be changed once the job order is released.');
            return;
        }
        setUpdating(true);
        try {
            await api.patch(`/job-orders/${id}`, { status: newStatus });
            fetchOrderDetails();
            fetchInventory();
        } catch (error) {
            console.error('Failed to update status', error);
            alert(error.response?.data?.message || 'Failed to update status');
        } finally {
            setUpdating(false);
        }
    };

    const handleCancelInvoice = async (e) => {
        e.preventDefault();
        if (order?.status !== 'pending') {
            alert('Only pending job orders can be cancelled.');
            return;
        }
        setCancelling(true);
        try {
            await api.post(`/job-orders/${id}/cancel`, {
                reason: cancelReason || cancelReasonCategory
            });
            setShowCancelModal(false);
            fetchOrderDetails();
            fetchOrderItems();
            fetchInventory();
        } catch (error) {
            console.error('Failed to cancel invoice', error);
            alert('Failed to cancel invoice');
        } finally {
            setCancelling(false);
        }
    };

    const handleReopenOrder = async () => {
        if (!window.confirm('Reopen this cancelled job order and invoice?')) return;
        setUpdating(true);
        try {
            await api.patch(`/job-orders/${id}`, { status: 'in_progress' });
            fetchOrderDetails();
            fetchOrderItems();
            fetchInventory();
        } catch (error) {
            console.error('Failed to reopen order', error);
            alert('Failed to reopen order');
        } finally {
            setUpdating(false);
        }
    };

    // Helper to strip "(Included with ...)" suffix for clean display while keeping DB link intact
    const getDisplayDescription = (description) =>
        String(description || '')
            .replace(/\s*[\(\[]Included with .+[\)\]]\s*$/i, '')
            .replace(/\s*\[Included\]\s*$/i, '')
            .trim();

    // Helper to determine if an order item is a package inclusion (Php 0.00 charge)
    const isItemInclusion = (item) => {
        if (!item) return false;
        const price = parseFloat(item.unit_price) || 0;
        const desc = (item.description || '').toLowerCase();
        return price === 0 || desc.includes('(included') || desc.includes('[included]');
    };

    // Helper to get inclusions for a service or inventory package line item
    const getServiceInclusionsForItem = (item) => {
        if (!item || !item.description || isItemInclusion(item)) return [];

        let matchInclusions = null;

        // 1. Check services
        const sMatch = (servicesList || []).find(
            s => s.name?.toLowerCase().trim() === item.description?.toLowerCase().trim()
        );
        if (sMatch && sMatch.inclusions) {
            matchInclusions = sMatch.inclusions;
        }

        // 2. Check inventory
        if (!matchInclusions) {
            const iMatch = (inventory || []).find(
                inv => (item.inventory_id && String(inv.id) === String(item.inventory_id)) ||
                       inv.name?.toLowerCase().trim() === item.description?.toLowerCase().trim() ||
                       (inv.part_number && inv.part_number.toLowerCase().trim() === item.description?.toLowerCase().trim())
            );
            if (iMatch && iMatch.inclusions) {
                matchInclusions = iMatch.inclusions;
            }
        }

        if (!matchInclusions) return [];

        let incs = [];
        if (Array.isArray(matchInclusions)) {
            incs = matchInclusions;
        } else if (typeof matchInclusions === 'string') {
            try {
                incs = JSON.parse(matchInclusions);
            } catch {
                incs = [];
            }
        }

        // Filter out any inclusions that are already recorded as separate line items in orderItems to prevent duplicates
        const existingDescs = (orderItems || []).map(o => (o.description || '').toLowerCase());
        return incs.filter(inc => {
            const incName = (inc.name || '').toLowerCase();
            return !existingDescs.some(d => d.includes(incName) && (d.includes('included') || d.includes('[included]')));
        });
    };

    // Splits order items into package lines (parent + its inclusions) and standalone charges not covered by any package
    const groupOrderItems = () => {
        const groups = [];
        const orphans = [];
        let last = null;

        (orderItems || []).forEach((item) => {
            if (isItemInclusion(item)) {
                const m = (item.description || '').match(/\(Included with (.+)\)\s*$/i);
                const parentName = m ? m[1].trim().toLowerCase() : null;
                const target = (parentName && groups.find(g => (g.item.description || '').trim().toLowerCase() === parentName)) || last;
                if (target) target.children.push(item);
                else orphans.push(item);
            } else {
                last = { item, children: [] };
                groups.push(last);
            }
        });

        const isPackage = (g) => g.children.length > 0 || getServiceInclusionsForItem(g.item).length > 0;
        return {
            groups,
            orphans,
            packages: groups.filter(isPackage),
            suggested: groups.filter(g => !isPackage(g)).map(g => g.item)
        };
    };

    // Renders invoice rows: grouped by tagged category (Required / Recommendation) when present, otherwise packages first then Suggested
    const renderGroupedRows = (colSpan, renderFn, { showSubtotal = false, onlyCategory = null } = {}) => {
        const { groups, orphans, packages, suggested } = groupOrderItems();

        const targetCat = onlyCategory ? String(onlyCategory).trim().toLowerCase() : null;
        const hasAnyCategory = !!targetCat || (orderItems || []).some(i => i.category && String(i.category).trim());
        if (hasAnyCategory) {
            const entries = [
                ...orphans.map(item => ({ item, children: [] })),
                ...groups
            ].filter((entry) => {
                if (!targetCat) return true;
                return String(entry.item.category || '').trim().toLowerCase() === targetCat;
            });

            if (entries.length === 0) return '';

            const buckets = [
                { key: 'required', label: 'Required', bg: '#eff6ff', border: '#2563eb', text: '#1d4ed8', items: [] },
                { key: 'recommendation', label: 'Recommendation', bg: '#fffbeb', border: '#f59e0b', text: '#b45309', items: [] },
                { key: 'uncategorized', label: 'Other Charges', bg: '#f8fafc', border: '#64748b', text: '#475569', items: [] }
            ];

            entries.forEach((entry) => {
                const rawCat = String(entry.item.category || '').trim().toLowerCase();
                if (rawCat === 'required') {
                    buckets[0].items.push(entry);
                } else if (rawCat === 'recommendation') {
                    buckets[1].items.push(entry);
                } else if (rawCat) {
                    let existing = buckets.find(b => b.key === rawCat);
                    if (!existing) {
                        existing = { key: rawCat, label: String(entry.item.category).trim(), bg: '#f8fafc', border: '#64748b', text: '#334155', items: [] };
                        buckets.splice(buckets.length - 1, 0, existing);
                    }
                    existing.items.push(entry);
                } else {
                    buckets[buckets.length - 1].items.push(entry);
                }
            });

            let html = '';
            buckets.forEach((bucket) => {
                if (bucket.items.length === 0) return;

                html += `
                <tr>
                    <td colspan="${colSpan}" style="background: ${bucket.bg}; border-top: 2px solid ${bucket.border}; padding: 7px 10px;">
                        <div style="font-size: 11px; font-weight: 800; color: ${bucket.text}; letter-spacing: 0.8px; text-transform: uppercase;">${escapeHtml(bucket.label)}</div>
                    </td>
                </tr>`;

                let bucketSubtotal = 0;
                bucket.items.forEach((entry) => {
                    html += renderFn(entry.item);
                    if (!isItemInclusion(entry.item)) {
                        bucketSubtotal += parseFloat(entry.item.total_price || (entry.item.quantity * entry.item.unit_price) || 0);
                    }
                    entry.children.forEach((child) => {
                        html += renderFn(child);
                        if (!isItemInclusion(child)) {
                            bucketSubtotal += parseFloat(child.total_price || (child.quantity * child.unit_price) || 0);
                        }
                    });
                });

                if (showSubtotal) {
                    html += `
                    <tr style="background: #f8fafc;">
                        <td colspan="${colSpan - 1}" class="text-right" style="font-size: 10px; font-weight: 700; color: #475569; text-transform: uppercase;">${escapeHtml(bucket.label)} Subtotal:</td>
                        <td class="text-right font-bold" style="font-size: 11px; color: #0f172a;">Php ${bucketSubtotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    </tr>`;
                }
            });

            return html;
        }

        if (packages.length === 0) {
            return (orderItems || []).map(renderFn).join('');
        }

        let html = orphans.map(renderFn).join('');
        packages.forEach((p) => {
            html += renderFn(p.item);
            html += p.children.map(renderFn).join('');
        });

        if (suggested.length > 0) {
            html += `
            <tr>
                <td colspan="${colSpan}" style="background: #fffbeb; border-top: 2px solid #f59e0b; padding: 8px 10px;">
                    <div style="font-size: 11px; font-weight: 800; color: #b45309; letter-spacing: 1px; text-transform: uppercase;">Suggested</div>
                    <div style="font-size: 9px; color: #92400e; margin-top: 1px;">Additional charges not included in the package</div>
                </td>
            </tr>`;
            html += suggested.map(renderFn).join('');
        }
        return html;
    };

    const printHtmlInvoice = (title, contentHtml) => {
        let iframe = document.getElementById('carshop-print-iframe');
        if (!iframe) {
            iframe = document.createElement('iframe');
            iframe.id = 'carshop-print-iframe';
            iframe.style.position = 'fixed';
            iframe.style.right = '0';
            iframe.style.bottom = '0';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = '0';
            document.body.appendChild(iframe);
        }

        const doc = iframe.contentWindow.document;
        doc.open();
        doc.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <title>${title}</title>
                <style>
                    @page {
                        size: A4 portrait;
                        margin: 12mm 15mm;
                    }
                    * {
                        box-sizing: border-box;
                    }
                    body {
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                        color: #1e293b;
                        margin: 0;
                        padding: 0;
                        font-size: 12px;
                        line-height: 1.4;
                        background: #fff;
                    }
                    .invoice-header {
                        display: flex;
                        justify-content: space-between;
                        align-items: flex-start;
                        border-bottom: 2px solid #e2e8f0;
                        padding-bottom: 12px;
                        margin-bottom: 16px;
                    }
                    .brand-logo {
                        max-height: 42px;
                        width: auto;
                        object-fit: contain;
                        margin-bottom: 4px;
                    }
                    .brand-title {
                        font-size: 20px;
                        font-weight: 800;
                        color: #0f172a;
                        margin: 0 0 4px 0;
                    }
                    .brand-sub {
                        font-size: 10px;
                        color: #64748b;
                        margin: 0;
                    }
                    .doc-meta {
                        text-align: right;
                    }
                    .doc-badge {
                        font-size: 16px;
                        font-weight: 800;
                        margin: 0 0 4px 0;
                    }
                    .doc-number {
                        font-size: 11px;
                        color: #475569;
                        margin: 2px 0;
                    }
                    .info-grid {
                        display: grid;
                        grid-template-columns: 1fr 1fr;
                        gap: 16px;
                        margin-bottom: 16px;
                    }
                    .info-card {
                        background: #f8fafc;
                        border: 1px solid #e2e8f0;
                        border-radius: 8px;
                        padding: 10px 14px;
                    }
                    .info-card h4 {
                        margin: 0 0 6px 0;
                        font-size: 10px;
                        text-transform: uppercase;
                        letter-spacing: 0.5px;
                        color: #475569;
                        border-bottom: 1px solid #cbd5e1;
                        padding-bottom: 4px;
                    }
                    .info-card p {
                        margin: 3px 0;
                        font-size: 11px;
                        color: #334155;
                    }
                    .banner-box {
                        padding: 8px 12px;
                        border-radius: 8px;
                        margin-bottom: 16px;
                        font-size: 11px;
                    }
                    .items-table {
                        width: 100%;
                        border-collapse: collapse;
                        margin-bottom: 16px;
                    }
                    .items-table th {
                        background: #1e293b;
                        color: #ffffff;
                        text-align: left;
                        padding: 8px 10px;
                        font-size: 10px;
                        text-transform: uppercase;
                        letter-spacing: 0.5px;
                    }
                    .items-table td {
                        padding: 8px 10px;
                        border-bottom: 1px solid #e2e8f0;
                        font-size: 11px;
                    }
                    .items-table tr:nth-child(even) td {
                        background: #f8fafc;
                    }
                    .text-right { text-align: right; }
                    .text-center { text-align: center; }
                    .totals-box {
                        margin-left: auto;
                        width: 280px;
                        background: #f8fafc;
                        border: 1px solid #e2e8f0;
                        border-radius: 8px;
                        padding: 10px 14px;
                        margin-bottom: 20px;
                    }
                    .total-line {
                        display: flex;
                        justify-content: space-between;
                        margin-bottom: 4px;
                        font-size: 11px;
                    }
                    .grand-total {
                        font-size: 14px;
                        font-weight: 800;
                        color: #0f172a;
                        border-top: 1px solid #cbd5e1;
                        padding-top: 6px;
                        margin-top: 6px;
                    }
                    .signatures {
                        display: flex;
                        justify-content: space-between;
                        margin-top: 30px;
                        margin-bottom: 20px;
                    }
                    .signature-box {
                        width: 200px;
                        text-align: center;
                        border-top: 1px solid #94a3b8;
                        padding-top: 6px;
                        font-size: 10px;
                        color: #64748b;
                    }
                    .footer-text {
                        text-align: center;
                        font-size: 9px;
                        color: #94a3b8;
                        border-top: 1px dashed #cbd5e1;
                        padding-top: 10px;
                        margin-top: 16px;
                    }
                    @media print {
                        body {
                            -webkit-print-color-adjust: exact;
                            print-color-adjust: exact;
                        }
                    }
                </style>
            </head>
            <body>
                ${contentHtml}
            </body>
            </html>
        `);
        doc.close();

        setTimeout(() => {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
        }, 200);
    };

    const escapeHtml = (str) =>
        String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const formatInvoiceDate = (dateValue) => {
        if (!dateValue) return new Date().toLocaleDateString();
        const str = String(dateValue).trim();
        const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
            const [, y, m, d] = match;
            return new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString();
        }
        const parsed = new Date(str);
        return isNaN(parsed.getTime()) ? new Date().toLocaleDateString() : parsed.toLocaleDateString();
    };

    const renderRecommendationHtml = () => {
        if (!order?.recommendation || !String(order.recommendation).trim()) return '';
        return `
            <div class="banner-box" style="background: #fffbeb; border: 1px solid #fcd34d; margin: 14px 0;">
                <p style="margin: 0 0 4px 0; font-size: 10px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.5px;">Recommendation</p>
                <p style="margin: 0; font-size: 11px; color: #1e293b; white-space: pre-wrap;">${escapeHtml(order.recommendation)}</p>
            </div>
        `;
    };

    const generateInvoice = () => {
        const invoiceDate = formatInvoiceDate(order.promised_at);
        const invNum = `INV-${(order.order_number || '').split('-')[1] || order.order_number}`;
        const { groups, orphans } = groupOrderItems();
        const requiredEntries = [
            ...orphans.map(item => ({ item, children: [] })),
            ...groups
        ].filter(entry => String(entry.item.category || '').trim().toLowerCase() === 'required');

        const calculatedItemsTotal = requiredEntries.reduce((sum, entry) => {
            let entryTotal = 0;
            if (!isItemInclusion(entry.item)) {
                entryTotal += parseFloat(entry.item.total_price || (entry.item.quantity * entry.item.unit_price) || 0);
            }
            entry.children.forEach((child) => {
                if (!isItemInclusion(child)) {
                    entryTotal += parseFloat(child.total_price || (child.quantity * child.unit_price) || 0);
                }
            });
            return sum + entryTotal;
        }, 0);
        const finalTotal = calculatedItemsTotal;
        const isPaid = order.payment_status === 'paid';
        const discountAmount = parseFloat(order.discount || 0);
        const paidAmount = parseFloat(order.amount_paid || 0);
        const netTotal = Math.max(0, finalTotal - discountAmount);
        const balanceDue = isPaid ? 0 : Math.max(0, netTotal - paidAmount);

        let rowCount = 0;
        const groupedRowsHtml = requiredEntries.length > 0 ? renderGroupedRows(5, (item) => {
            const isIncluded = isItemInclusion(item);
            if (!isIncluded) rowCount++;
            const itemRow = `
            <tr>
                <td class="text-center">${isIncluded ? '↳' : rowCount}</td>
                <td>
                    <strong>${escapeHtml(getDisplayDescription(item.description)) || 'N/A'}</strong>
                    ${isIncluded ? ' <span style="display: inline-block; font-size: 8.5px; font-weight: 700; color: #047857; background: #d1fae5; border: 1px solid #6ee7b7; padding: 0.5px 5px; border-radius: 9999px; margin-left: 6px;">INCLUDED</span>' : ''}
                </td>
                <td class="text-center">${parseFloat(item.quantity || 1).toFixed(2)}</td>
                <td class="text-right">${isIncluded ? '<span style="color: #047857; font-weight: 600;">INCLUDED</span>' : `Php ${parseFloat(item.unit_price || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</td>
                <td class="text-right font-bold">${isIncluded ? '<span style="color: #047857; font-weight: 600;">Php 0.00</span>' : `Php ${parseFloat(item.total_price || (item.quantity * item.unit_price) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</td>
            </tr>
            `;

            const catalogInclusions = getServiceInclusionsForItem(item);
            const inclusionRows = catalogInclusions.map((inc) => `
            <tr style="background: #f8fafc;">
                <td class="text-center" style="color: #94a3b8; font-size: 10px;">↳</td>
                <td style="padding-left: 20px;">
                    <span style="color: #334155; font-weight: 500;">${inc.name}</span>
                    <span style="display: inline-block; font-size: 8.5px; font-weight: 700; color: #047857; background: #d1fae5; border: 1px solid #6ee7b7; padding: 0.5px 5px; border-radius: 9999px; margin-left: 6px;">INCLUDED</span>
                </td>
                <td class="text-center" style="color: #64748b;">${parseFloat(inc.quantity || 1).toFixed(2)}</td>
                <td class="text-right" style="color: #047857; font-weight: 600; font-size: 10px;">INCLUDED</td>
                <td class="text-right font-bold" style="color: #047857; font-size: 10px;">Php 0.00</td>
            </tr>
            `).join('');

            return itemRow + inclusionRows;
        }, { showSubtotal: true, onlyCategory: 'required' }) : '';
        const rows = groupedRowsHtml || `<tr><td colspan="5" class="text-center">No required parts or services recorded.</td></tr>`;

        const html = `
            <div class="invoice-header">
                <div>
                    <img src="/logo.png" class="brand-logo" alt="RADI8" />
                </div>
                <div class="doc-meta">
                    <div class="doc-badge" style="color: ${isPaid ? '#059669' : '#0f172a'};">
                        INVOICE ${isPaid ? '<span style="background: #d1fae5; color: #047857; border: 1px solid #6ee7b7; font-size: 11px; padding: 2px 8px; border-radius: 9999px; margin-left: 6px;">PAID</span>' : ''}
                    </div>
                    <div class="doc-number"><strong>Invoice #:</strong> ${invNum}</div>
                    <div class="doc-number"><strong>Date:</strong> ${invoiceDate}</div>
                    <div class="doc-number"><strong>Order #:</strong> ${order.order_number}</div>
                    <div class="doc-number"><strong>Payment Status:</strong> <span style="font-weight: 700; color: ${isPaid ? '#047857' : '#64748b'};">${(order.payment_status || 'unpaid').toUpperCase()}</span></div>
                </div>
            </div>

            <div class="info-grid">
                <div class="info-card">
                    <h4>Customer Details</h4>
                    <p><strong>Name:</strong> ${order.customer?.full_name || 'Walk-in Customer'}</p>
                    <p><strong>Contact:</strong> ${order.customer?.contact_number || 'N/A'}</p>
                    <p><strong>Address:</strong> ${order.customer?.address || 'N/A'}</p>
                </div>
                <div class="info-card">
                    <h4>Vehicle Details</h4>
                    <p><strong>Plate No:</strong> ${order.vehicle?.plate_number || 'N/A'}</p>
                    <p><strong>Unit:</strong> ${order.vehicle?.brand || ''} ${order.vehicle?.model || ''} (${order.vehicle?.year || 'N/A'})</p>
                    <p><strong>VIN:</strong> ${order.vehicle?.vin || 'N/A'}</p>
                </div>
            </div>

            <table class="items-table">
                <thead>
                    <tr>
                        <th style="width: 30px;" class="text-center">#</th>
                        <th>Description</th>
                        <th style="width: 50px;" class="text-center">Qty</th>
                        <th style="width: 100px;" class="text-right">Unit Price</th>
                        <th style="width: 110px;" class="text-right">Total</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                </tbody>
            </table>

            <div class="totals-box">
                <div class="total-line">
                    <span>Subtotal:</span>
                    <span>Php ${finalTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                ${discountAmount > 0 ? `
                <div class="total-line" style="color: #047857;">
                    <span>Discount:</span>
                    <span>- Php ${discountAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>` : ''}
                <div class="total-line grand-total">
                    <span>${isPaid ? 'TOTAL INVOICE:' : 'TOTAL DUE:'}</span>
                    <span style="color: #2563eb;">Php ${netTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                ${(isPaid || paidAmount > 0) ? `
                <div class="total-line" style="color: #047857; font-weight: 600; margin-top: 4px; border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                    <span>Amount Paid:</span>
                    <span>Php ${(isPaid ? (paidAmount > 0 ? paidAmount : netTotal) : paidAmount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div class="total-line" style="color: ${isPaid ? '#047857' : '#dc2626'}; font-weight: 800; font-size: 13px;">
                    <span>BALANCE DUE:</span>
                    <span>${isPaid ? 'Php 0.00 [PAID IN FULL]' : `Php ${balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</span>
                </div>` : ''}
            </div>

            ${isPaid ? `
            <div style="margin: 16px 0; padding: 10px 14px; background: #ecfdf5; border: 1.5px solid #10b981; border-radius: 6px; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <div style="font-weight: 800; color: #065f46; font-size: 11px; letter-spacing: 0.5px;">✓ PAYMENT COMPLETED & SETTLED</div>
                    <div style="font-size: 10px; color: #047857; margin-top: 2px;">
                        ${(order.payments && order.payments.length > 0) ? `Method: ${order.payments[0].payment_method || 'Cash'} ${order.payments[0].reference_number ? `| Ref: ${order.payments[0].reference_number}` : ''} | Date: ${new Date(order.payments[0].payment_date || order.payments[0].created_at).toLocaleDateString()}` : 'Payment officially received and recorded in system.'}
                    </div>
                </div>
                <div style="font-weight: 900; color: #047857; font-size: 15px; border: 2px solid #047857; padding: 2px 10px; border-radius: 4px; letter-spacing: 1px;">
                    PAID
                </div>
            </div>
            ` : ''}

            ${renderRecommendationHtml()}

            <div class="signatures">
                <div class="signature-box">Service Advisor Signature</div>
                <div class="signature-box">Customer Conforme / Signature</div>
            </div>

            <div class="footer-text">
                Thank you for your business! Please keep this invoice for your warranty records.<br>
                RADI8 System Generated Document
            </div>
        `;

        printHtmlInvoice(`Invoice_${order.order_number}`, html);
    };

    const printTemporaryInvoice = () => {
        const invoiceDate = formatInvoiceDate(order.promised_at);
        const tempInvNum = `TINV-${(order.order_number || '').replace(/^JO-/, '')}`;
        const calculatedItemsTotal = orderItems.reduce((sum, item) => {
            if (isItemInclusion(item)) return sum;
            return sum + parseFloat(item.total_price || (item.quantity * item.unit_price) || 0);
        }, 0);
        const finalTotal = calculatedItemsTotal;

        let tempRowCount = 0;
        const rows = orderItems.length > 0 ? renderGroupedRows(6, (item) => {
            const isIncluded = isItemInclusion(item);
            if (!isIncluded) tempRowCount++;
            const itemRow = `
            <tr>
                <td class="text-center">${isIncluded ? '↳' : tempRowCount}</td>
                <td>
                    <strong>${escapeHtml(getDisplayDescription(item.description)) || 'N/A'}</strong>
                    ${isIncluded ? ' <span style="display: inline-block; font-size: 8.5px; font-weight: 700; color: #047857; background: #d1fae5; border: 1px solid #6ee7b7; padding: 0.5px 5px; border-radius: 9999px; margin-left: 6px;">INCLUDED</span>' : ''}
                </td>
                <td class="text-center">${(item.item_type || 'part').toUpperCase()}</td>
                <td class="text-center">${item.condition ? escapeHtml(item.condition) : '-'}</td>
                <td class="text-center">${parseFloat(item.quantity || 1).toFixed(2)}</td>
                <td class="text-right font-bold">${isIncluded ? '<span style="color: #047857; font-weight: 600;">Php 0.00</span>' : `Php ${parseFloat(item.total_price || (item.quantity * item.unit_price) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</td>
            </tr>
            `;

            const catalogInclusions = getServiceInclusionsForItem(item);
            const inclusionRows = catalogInclusions.map((inc) => `
            <tr style="background: #f8fafc;">
                <td class="text-center" style="color: #94a3b8; font-size: 10px;">↳</td>
                <td style="padding-left: 20px;">
                    <span style="color: #334155; font-weight: 500;">${inc.name}</span>
                    <span style="display: inline-block; font-size: 8.5px; font-weight: 700; color: #047857; background: #d1fae5; border: 1px solid #6ee7b7; padding: 0.5px 5px; border-radius: 9999px; margin-left: 6px;">INCLUDED</span>
                </td>
                <td class="text-center">${(inc.item_type || 'part').toUpperCase()}</td>
                <td class="text-center" style="color: #94a3b8;">-</td>
                <td class="text-center" style="color: #64748b;">${parseFloat(inc.quantity || 1).toFixed(2)}</td>
                <td class="text-right font-bold" style="color: #047857; font-size: 10px;">Php 0.00</td>
            </tr>
            `).join('');

            return itemRow + inclusionRows;
        }, { showSubtotal: true }) : `<tr><td colspan="6" class="text-center">No parts or services recorded.</td></tr>`;

        const html = `
            <div class="invoice-header">
                <div>
                    <img src="/logo.png" class="brand-logo" alt="RADI8" />
                </div>
                <div class="doc-meta">
                    <div class="doc-badge" style="color: #d97706;">TEMPORARY INVOICE</div>
                    <div style="font-size: 9px; font-weight: bold; color: #b45309; margin-bottom: 4px;">[ DRAFT / ESTIMATE BILLING ]</div>
                    <div class="doc-number"><strong>Temp Inv #:</strong> ${tempInvNum}</div>
                    <div class="doc-number"><strong>Date:</strong> ${invoiceDate}</div>
                    <div class="doc-number"><strong>JO #:</strong> ${order.order_number}</div>
                </div>
            </div>

            <div class="info-grid">
                <div class="info-card">
                    <h4>Bill To / Customer</h4>
                    <p><strong>Name:</strong> ${order.customer?.full_name || 'Walk-in Customer'}</p>
                    <p><strong>Contact:</strong> ${order.customer?.contact_number || 'N/A'}</p>
                    <p><strong>Address:</strong> ${order.customer?.address || 'N/A'}</p>
                </div>
                <div class="info-card">
                    <h4>Vehicle Information</h4>
                    <p><strong>Plate No:</strong> ${order.vehicle?.plate_number || 'N/A'}</p>
                    <p><strong>Model:</strong> ${order.vehicle?.brand || ''} ${order.vehicle?.model || ''} (${order.vehicle?.year || 'N/A'})</p>
                    <p><strong>VIN:</strong> ${order.vehicle?.vin || 'N/A'}</p>
                </div>
            </div>

            <table class="items-table">
                <thead>
                    <tr>
                        <th style="width: 30px;" class="text-center">#</th>
                        <th>Item / Service Description</th>
                        <th style="width: 70px;" class="text-center">Type</th>
                        <th style="width: 105px;" class="text-center">Condition</th>
                        <th style="width: 50px;" class="text-center">Qty</th>
                        <th style="width: 120px;" class="text-right">Total Amount</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                </tbody>
            </table>

            <div class="totals-box">
                <div class="total-line">
                    <span>Status:</span>
                    <span style="font-weight: bold;">${(order.status || 'PENDING').toUpperCase()}</span>
                </div>
                <div class="total-line grand-total">
                    <span style="color: #d97706;">TOTAL DUE:</span>
                    <span style="color: #d97706;">Php ${finalTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
            </div>

            ${renderRecommendationHtml()}

            <div class="signatures">
                <div class="signature-box">Prepared by: ${order.advisor?.name || 'Service Advisor'}</div>
                <div class="signature-box">Customer Conforme / Signature</div>
            </div>

            <div class="footer-text">
                * NOTICE: This is a Temporary Invoice for estimation and billing review. Amounts may vary upon final vehicle release. Not an official receipt.<br>
                RADI8 System Generated Document
            </div>
        `;

        printHtmlInvoice(`Temporary_Invoice_${order.order_number}`, html);
    };

    const printServiceInvoice = () => {
        const invoiceDate = formatInvoiceDate(order.promised_at);
        const srvInvNum = `SRV-${(order.order_number || '').replace(/^JO-/, '')}`;
        const partsCount = orderItems.filter(i => (i.item_type || 'part') === 'part').length;
        const laborCount = orderItems.filter(i => (i.item_type || 'part') !== 'part').length;

        let rowIdx = 0;
        const rows = orderItems.length > 0 ? renderGroupedRows(5, (item) => {
            const isIncluded = isItemInclusion(item);
            if (!isIncluded) rowIdx++;
            const itemRow = `
            <tr>
                <td class="text-center">${isIncluded ? '↳' : rowIdx}</td>
                <td>
                    <strong>${escapeHtml(getDisplayDescription(item.description)) || 'N/A'}</strong>
                    ${isIncluded ? ' <span style="display: inline-block; font-size: 8.5px; font-weight: 700; color: #047857; background: #d1fae5; border: 1px solid #6ee7b7; padding: 0.5px 5px; border-radius: 9999px; margin-left: 6px;">INCLUDED</span>' : ''}
                </td>
                <td class="text-center">${(item.item_type || 'part').toUpperCase()}</td>
                <td class="text-center">${item.quantity}</td>
                <td class="text-center" style="color: #16a34a; font-weight: 600;">Verified / Installed</td>
            </tr>
            `;

            const catalogInclusions = getServiceInclusionsForItem(item);
            const inclusionRows = catalogInclusions.map((inc) => `
            <tr style="background: #f8fafc;">
                <td class="text-center" style="color: #94a3b8; font-size: 10px;">↳</td>
                <td style="padding-left: 20px;">
                    <span style="color: #334155; font-weight: 500;">${inc.name}</span>
                    <span style="display: inline-block; font-size: 8.5px; font-weight: 700; color: #047857; background: #d1fae5; border: 1px solid #6ee7b7; padding: 0.5px 5px; border-radius: 9999px; margin-left: 6px;">INCLUDED</span>
                </td>
                <td class="text-center" style="color: #64748b; font-size: 10px;">${(inc.item_type || 'INCLUSION').toUpperCase()}</td>
                <td class="text-center" style="color: #64748b;">${inc.quantity}</td>
                <td class="text-center" style="color: #047857; font-weight: 600; font-size: 10px;">Package Included</td>
            </tr>
            `).join('');

            return itemRow + inclusionRows;
        }) : `<tr><td colspan="5" class="text-center">No parts or services recorded.</td></tr>`;

        const html = `
            <div class="invoice-header">
                <div>
                    <img src="/logo.png" class="brand-logo" alt="RADI8" />
                </div>
                <div class="doc-meta">
                    <div class="doc-badge" style="color: #2563eb;">SERVICE INVOICE</div>
                    <div style="font-size: 9px; font-weight: bold; color: #1d4ed8; margin-bottom: 4px;">[ WORK ORDER & SERVICE RECORD ]</div>
                    <div class="doc-number"><strong>Service Inv #:</strong> ${srvInvNum}</div>
                    <div class="doc-number"><strong>Date:</strong> ${invoiceDate}</div>
                    <div class="doc-number"><strong>JO #:</strong> ${order.order_number}</div>
                </div>
            </div>

            <div class="info-grid">
                <div class="info-card">
                    <h4>Customer Details</h4>
                    <p><strong>Name:</strong> ${order.customer?.full_name || 'Walk-in Customer'}</p>
                    <p><strong>Contact:</strong> ${order.customer?.contact_number || 'N/A'}</p>
                    <p><strong>Address:</strong> ${order.customer?.address || 'N/A'}</p>
                </div>
                <div class="info-card">
                    <h4>Vehicle Details</h4>
                    <p><strong>Plate No:</strong> ${order.vehicle?.plate_number || 'N/A'}</p>
                    <p><strong>Model:</strong> ${order.vehicle?.brand || ''} ${order.vehicle?.model || ''} (${order.vehicle?.year || 'N/A'})</p>
                    <p><strong>VIN:</strong> ${order.vehicle?.vin || 'N/A'}</p>
                </div>
            </div>

            ${(order.description || order.diagnosis) ? `
                <div class="banner-box" style="background: #f8fafc; border: 1px solid #e2e8f0;">
                    <p style="margin: 2px 0;"><strong>Service Scope:</strong> ${order.description || 'General inspection & repair'}</p>
                    ${order.diagnosis ? `<p style="margin: 2px 0;"><strong>Diagnosis / Action:</strong> ${order.diagnosis}</p>` : ''}
                </div>
            ` : ''}

            <table class="items-table">
                <thead>
                    <tr>
                        <th style="width: 30px;" class="text-center">#</th>
                        <th>Part / Service Description</th>
                        <th style="width: 80px;" class="text-center">Type</th>
                        <th style="width: 50px;" class="text-center">Qty</th>
                        <th style="width: 140px;" class="text-center">Verification Status</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                </tbody>
            </table>

            <div class="banner-box" style="background: #f8fafc; border: 1px solid #e2e8f0; margin-bottom: 16px;">
                <strong>WORK ORDER SUMMARY:</strong> Total Parts: ${partsCount} item(s) | Labor Operations: ${laborCount} service(s) | Status: ${(order.status || '').toUpperCase()}
            </div>

            ${renderRecommendationHtml()}

            <div class="signatures">
                <div class="signature-box">Technician: ${order.mechanic?.name || '___________________'}</div>
                <div class="signature-box">Service Advisor: ${order.advisor?.name || '___________________'}</div>
                <div class="signature-box">Customer Vehicle Acceptance</div>
            </div>

            <div class="footer-text">
                * NOTE: This Service Invoice is an official technical record of services rendered and parts installed. No monetary amounts are stated.<br>
                RADI8 System Generated Document
            </div>
        `;

        printHtmlInvoice(`Service_Invoice_${order.order_number}`, html);
    };

    const printCancelledInvoice = () => {
        const invoiceDate = formatInvoiceDate(order.promised_at);
        const voidInvNum = `INV-${(order.order_number || '').replace(/^JO-/, '')} (VOID)`;
        const calculatedItemsTotal = orderItems.reduce((sum, item) => sum + parseFloat(item.total_price || (item.quantity * item.unit_price) || 0), 0);
        const originalTotal = parseFloat(order.actual_cost || order.estimated_cost || calculatedItemsTotal || 0);

        let cancelRowIdx = 0;
        const rows = orderItems.length > 0 ? renderGroupedRows(6, (item) => {
            const isIncluded = isItemInclusion(item);
            if (!isIncluded) cancelRowIdx++;
            return `
            <tr>
                <td class="text-center">${isIncluded ? '↳' : cancelRowIdx}</td>
                <td><strong>${escapeHtml(getDisplayDescription(item.description)) || 'N/A'} [VOID]</strong></td>
                <td class="text-center">${(item.item_type || 'part').toUpperCase()}</td>
                <td class="text-center">${item.quantity}</td>
                <td class="text-right" style="color: #64748b; text-decoration: line-through;">Php ${parseFloat(item.unit_price || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td class="text-right font-bold" style="color: #dc2626;">Php 0.00</td>
            </tr>
            `;
        }) : `<tr><td colspan="6" class="text-center">No items recorded on this cancelled invoice.</td></tr>`;

        const html = `
            <div class="invoice-header" style="border-bottom: 2px solid #fecaca; background: #fff5f5; padding: 12px; border-radius: 8px;">
                <div>
                    <img src="/logo.png" class="brand-logo" alt="RADI8" />
                </div>
                <div class="doc-meta">
                    <div class="doc-badge" style="color: #dc2626;">CANCELLED INVOICE</div>
                    <div style="font-size: 9px; font-weight: bold; color: #b91c1c; margin-bottom: 4px;">[ VOIDED - NO PAYMENT DUE ]</div>
                    <div class="doc-number"><strong>Invoice #:</strong> ${voidInvNum}</div>
                    <div class="doc-number"><strong>Date:</strong> ${invoiceDate}</div>
                    <div class="doc-number"><strong>JO #:</strong> ${order.order_number}</div>
                </div>
            </div>

            <div class="banner-box" style="background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; margin-top: 14px;">
                <p style="margin: 0; font-weight: bold;">NOTICE OF INVOICE CANCELLATION:</p>
                <p style="margin: 3px 0 0 0; font-size: 10px;">
                    ${order.cancellation_reason ? `Reason: ${order.cancellation_reason}` : 'Reason: Order cancelled by authorized user.'}
                    ${order.cancelled_at ? ` | Cancelled on: ${new Date(order.cancelled_at).toLocaleString()}` : ''}
                </p>
            </div>

            <div class="info-grid">
                <div class="info-card">
                    <h4>Customer Details</h4>
                    <p><strong>Name:</strong> ${order.customer?.full_name || 'Walk-in Customer'}</p>
                    <p><strong>Contact:</strong> ${order.customer?.contact_number || 'N/A'}</p>
                    <p><strong>Address:</strong> ${order.customer?.address || 'N/A'}</p>
                </div>
                <div class="info-card">
                    <h4>Vehicle Details</h4>
                    <p><strong>Plate No:</strong> ${order.vehicle?.plate_number || 'N/A'}</p>
                    <p><strong>Model:</strong> ${order.vehicle?.brand || ''} ${order.vehicle?.model || ''} (${order.vehicle?.year || 'N/A'})</p>
                    <p><strong>VIN:</strong> ${order.vehicle?.vin || 'N/A'}</p>
                </div>
            </div>

            <table class="items-table">
                <thead>
                    <tr style="background: #475569;">
                        <th style="width: 30px;" class="text-center">#</th>
                        <th>Item / Service Description</th>
                        <th style="width: 70px;" class="text-center">Type</th>
                        <th style="width: 50px;" class="text-center">Qty</th>
                        <th style="width: 110px;" class="text-right">Original Unit Price</th>
                        <th style="width: 100px;" class="text-right">Amount Due</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                </tbody>
            </table>

            <div class="totals-box" style="background: #fef2f2; border: 1px solid #fecaca;">
                <div class="total-line" style="color: #991b1b;">
                    <span>ORIGINAL AMOUNT:</span>
                    <span>Php ${originalTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div class="total-line" style="color: #991b1b; font-weight: bold;">
                    <span>STATUS:</span>
                    <span>CANCELLED / VOID</span>
                </div>
                <div class="total-line grand-total" style="color: #dc2626;">
                    <span>AMOUNT DUE:</span>
                    <span>Php 0.00</span>
                </div>
            </div>

            ${renderRecommendationHtml()}

            <div class="signatures">
                <div class="signature-box">Authorized Cancellation / Supervisor</div>
                <div class="signature-box">Customer Notification / Conforme</div>
            </div>

            <div class="footer-text">
                * VOID TRANSACTION: This invoice is formally cancelled and invalidated. No liabilities or balances are outstanding.<br>
                RADI8 System Generated Void Record
            </div>
        `;

        printHtmlInvoice(`Cancelled_Invoice_${order.order_number}`, html);
    };

    if (loading) return <div className="p-8 text-white text-center">Loading job order...</div>;
    if (!order) return <div className="p-8 text-white text-center">Job order not found.</div>;

    return (
        <div className="space-y-6">
            <button
                onClick={() => navigate(-1)}
                className="flex items-center text-slate-400 hover:text-white transition-colors"
            >
                <ArrowLeftIcon className="h-4 w-4 mr-2" />
                Back to Job Orders
            </button>

            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white flex items-center flex-wrap gap-2.5">
                        {order.order_number}
                        <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase border ${
                            order.status === 'cancelled'
                                ? 'bg-red-500/10 text-red-400 border-red-500/20'
                                : 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                        }`}>
                            {order.status.replace('_', ' ')}
                        </span>
                        {order.payment_status === 'paid' ? (
                            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase border bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-sm">
                                <CheckCircleIcon className="h-3.5 w-3.5 mr-1 text-emerald-400" />
                                Paid
                            </span>
                        ) : order.payment_status === 'partial' ? (
                            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase border bg-amber-500/15 text-amber-400 border-amber-500/30">
                                Partial Payment
                            </span>
                        ) : (
                            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase border bg-slate-800 text-slate-400 border-slate-700">
                                Unpaid
                            </span>
                        )}
                    </h1>
                    <p className="text-slate-400">Created on {new Date(order.created_at).toLocaleDateString()}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    <button
                        onClick={generateInvoice}
                        className="flex items-center px-4 py-2 bg-slate-800 text-white rounded-xl border border-slate-700 hover:bg-slate-700 transition-all text-sm font-semibold shadow-sm"
                        title="Generate Standard Invoice"
                    >
                        <DocumentTextIcon className="h-4 w-4 mr-2 text-slate-400" />
                        Generate Invoice
                    </button>
                    <button
                        onClick={printTemporaryInvoice}
                        className="flex items-center px-4 py-2 bg-slate-800 text-amber-300 rounded-xl border border-slate-700 hover:bg-slate-700 hover:border-amber-500/30 transition-all text-sm font-semibold shadow-sm"
                        title="Print Temporary Invoice (with total amount)"
                    >
                        <PrinterIcon className="h-4 w-4 mr-2 text-amber-400" />
                        Temporary Invoice
                    </button>
                    <button
                        onClick={printServiceInvoice}
                        className="flex items-center px-4 py-2 bg-slate-800 text-blue-300 rounded-xl border border-slate-700 hover:bg-slate-700 hover:border-blue-500/30 transition-all text-sm font-semibold shadow-sm"
                        title="Print Service Invoice (work order record with no amounts)"
                    >
                        <DocumentTextIcon className="h-4 w-4 mr-2 text-blue-400" />
                        Service Invoice (No Amount)
                    </button>
                    {order.status === 'cancelled' && (
                        <button
                            onClick={printCancelledInvoice}
                            className="flex items-center px-4 py-2 rounded-xl border transition-all text-sm font-semibold shadow-sm bg-red-500/20 text-red-300 border-red-500/40 hover:bg-red-500/30"
                            title="Print Cancelled / Voided Invoice"
                        >
                            <XCircleIcon className="h-4 w-4 mr-2 text-red-400" />
                            Cancelled Invoice
                        </button>
                    )}
                    {order.status === 'pending' && (
                        <button
                            onClick={() => setShowCancelModal(true)}
                            className="flex items-center px-4 py-2 bg-red-500/10 text-red-400 rounded-xl border border-red-500/20 hover:bg-red-500/20 hover:border-red-500/40 transition-all text-sm font-semibold shadow-sm cursor-pointer"
                            title="Cancel this pending job order and invoice"
                        >
                            <XCircleIcon className="h-4 w-4 mr-1.5" />
                            Cancel Invoice
                        </button>
                    )}
                    {order.status === 'cancelled' && (
                        <button
                            onClick={handleReopenOrder}
                            disabled={updating}
                            className="flex items-center px-4 py-2 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20 hover:bg-emerald-500/20 transition-all text-sm font-semibold shadow-sm cursor-pointer"
                            title="Reopen cancelled invoice"
                        >
                            <CheckCircleIcon className="h-4 w-4 mr-1.5 text-emerald-400" />
                            Reopen Order
                        </button>
                    )}
                    <button
                        onClick={() => navigate(`/job-orders/edit/${id}`)}
                        className="px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-all text-sm font-semibold shadow-lg shadow-blue-500/20"
                    >
                        Edit Order
                    </button>
                </div>
            </div>

            {/* Cancelled Banner */}
            {order.status === 'cancelled' && (
                <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-300 shadow-lg">
                    <div className="flex items-center space-x-3">
                        <div className="p-2 bg-red-500/20 rounded-xl text-red-400">
                            <XCircleIcon className="h-6 w-6 flex-shrink-0" />
                        </div>
                        <div>
                            <p className="font-bold text-white text-sm">This Invoice & Job Order has been CANCELLED</p>
                            <p className="text-xs text-red-300/80 mt-0.5">
                                Reason: <span className="font-semibold text-white">{order.cancellation_reason || 'Not specified'}</span>
                                {order.cancelled_at && ` • Cancelled on ${new Date(order.cancelled_at).toLocaleDateString()}`}
                                {' '}• Parts have been returned to inventory.
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={printCancelledInvoice}
                        className="px-3.5 py-1.5 bg-red-600/30 hover:bg-red-600/50 text-red-200 rounded-lg text-xs font-semibold border border-red-500/40 transition-all self-start sm:self-auto flex items-center"
                    >
                        <PrinterIcon className="h-3.5 w-3.5 mr-1.5" />
                        Print Cancelled Document
                    </button>
                </div>
            )}

            {/* Payment Completed Banner */}
            {order.payment_status === 'paid' && (
                <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-emerald-300 shadow-lg">
                    <div className="flex items-center space-x-3.5">
                        <div className="p-2.5 bg-emerald-500/20 rounded-xl text-emerald-400 border border-emerald-500/30 flex-shrink-0">
                            <CheckCircleIcon className="h-6 w-6" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h4 className="font-bold text-white text-base">Payment Completed</h4>
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    Fully Settled
                                </span>
                            </div>
                            <p className="text-xs text-emerald-300/90 mt-1">
                                Amount Paid: <span className="font-bold text-white">₱{parseFloat(order.amount_paid || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                {parseFloat(order.discount || 0) > 0 && (
                                    <span> • Discount: <span className="font-bold text-white">₱{parseFloat(order.discount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></span>
                                )}
                                {order.payments && order.payments.length > 0 && (
                                    <span>
                                        {' • Method: '}
                                        <span className="font-semibold text-white">
                                            {order.payments[order.payments.length - 1].payment_method || 'Cash'}
                                        </span>
                                        {order.payments[order.payments.length - 1].reference_number && (
                                            <span> (Ref: {order.payments[order.payments.length - 1].reference_number})</span>
                                        )}
                                        {order.payments[order.payments.length - 1].payment_date && (
                                            <span> on {new Date(order.payments[order.payments.length - 1].payment_date).toLocaleDateString()}</span>
                                        )}
                                    </span>
                                )}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-auto">
                        <span className="text-xs font-semibold px-3 py-1.5 bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 rounded-lg">
                            Balance Due: ₱0.00
                        </span>
                    </div>
                </div>
            )}

            {/* Status Progress Bar */}
            <div className="bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-800 shadow-lg overflow-x-auto">
                {isOrderReleased && (
                    <div className="mb-4 flex items-center gap-2 text-xs text-amber-400 font-medium">
                        <LockClosedIcon className="h-4 w-4 flex-shrink-0" />
                        <span>Status is locked because this job order has been released.</span>
                    </div>
                )}
                <div className="flex items-center min-w-[800px]">
                    {statusSteps.map((step, index) => {
                        const isCurrent = order.status === step.id;
                        const isPast = statusSteps.findIndex(s => s.id === order.status) >= index;

                        return (
                            <div key={step.id} className="flex-1 flex flex-col items-center relative">
                                {index !== 0 && (
                                    <div className={`absolute left-0 right-1/2 top-4 h-0.5 -translate-y-1/2 ${isPast ? 'bg-blue-500' : 'bg-slate-800'}`}></div>
                                )}
                                {index !== statusSteps.length - 1 && (
                                    <div className={`absolute right-0 left-1/2 top-4 h-0.5 -translate-y-1/2 ${isPast && order.status !== step.id ? 'bg-blue-500' : 'bg-slate-800'}`}></div>
                                )}
                                <button
                                    disabled={updating || isOrderReleased}
                                    title={isOrderReleased ? 'Status is locked once released' : `Set status to ${step.label}`}
                                    onClick={() => updateStatus(step.id)}
                                    className={`relative z-10 h-8 w-8 rounded-full flex items-center justify-center transition-all ${isCurrent ? 'bg-blue-600 ring-4 ring-blue-500/20 scale-110' :
                                            isPast ? 'bg-blue-500' : 'bg-slate-800 border border-slate-700'
                                        } ${isOrderReleased ? 'cursor-not-allowed opacity-85' : ''}`}
                                >
                                    {isPast && !isCurrent ? (
                                        <div className="h-2 w-2 bg-white rounded-full"></div>
                                    ) : (
                                        <div className={`h-2 w-2 rounded-full ${isCurrent ? 'bg-white' : 'bg-slate-600'}`}></div>
                                    )}
                                </button>
                                <span className={`mt-3 text-[10px] font-bold uppercase tracking-wider ${isCurrent ? 'text-blue-400' : 'text-slate-500'}`}>
                                    {step.label}
                                </span>
                            </div>
                        );
                    })}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                <div className="lg:col-span-3 space-y-6">
                    {/* Work Description */}
                    <div className="bg-slate-900 rounded-2xl border border-slate-800 p-8 shadow-xl">
                        <h3 className="text-white font-bold mb-6 flex items-center">
                            <WrenchIcon className="h-5 w-5 mr-2 text-blue-400" />
                            Work Description
                        </h3>
                        <div className="space-y-4">
                            <div className="bg-slate-800/50 p-4 rounded-xl border border-slate-700">
                                <p className="text-slate-400 text-xs font-bold uppercase mb-2 tracking-wider">Customer Complaint</p>
                                <p className="text-white">{order.description}</p>
                            </div>
                            {order.diagnosis && (
                                <div className="bg-blue-600/5 p-4 rounded-xl border border-blue-500/10">
                                    <p className="text-blue-400 text-xs font-bold uppercase mb-2 tracking-wider">Technical Diagnosis</p>
                                    <p className="text-slate-200 whitespace-pre-wrap">{order.diagnosis}</p>
                                </div>
                            )}
                            {order.recommendation && (
                                <div className="bg-amber-500/5 p-4 rounded-xl border border-amber-500/20">
                                    <p className="text-amber-400 text-xs font-bold uppercase mb-2 tracking-wider">Recommendation</p>
                                    <p className="text-slate-200 whitespace-pre-wrap">{order.recommendation}</p>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Parts & Services Table */}
                    <div className="bg-slate-900 rounded-2xl border border-slate-800 p-8 shadow-xl">
                        <div className="flex items-center justify-between mb-6">
                            <h3 className="text-white font-bold flex items-center">
                                <ClipboardDocumentListIcon className="h-5 w-5 mr-2 text-blue-400" />
                                Parts & Services
                            </h3>
                        </div>

                        <div className="overflow-x-auto min-h-[340px] pb-40">
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="text-slate-500 text-xs uppercase tracking-wider border-b border-slate-800 bg-slate-800/20">
                                        <th className="px-4 py-3 font-semibold w-36">Type</th>
                                        <th className="px-4 py-3 font-semibold">Description / Part</th>
                                        <th className="px-4 py-3 font-semibold w-40">Condition</th>
                                        <th className="px-4 py-3 font-semibold w-40">Category</th>
                                        <th className="px-4 py-3 font-semibold text-center w-28">Qty</th>
                                        <th className="px-4 py-3 font-semibold text-right w-32">Price</th>
                                        <th className="px-4 py-3 font-semibold text-right w-32">Total</th>
                                        <th className="px-4 py-3 w-12"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-800">
                                    {orderItems.map((item) => {
                                        const isIncluded = isItemInclusion(item);
                                        const catalogInclusions = getServiceInclusionsForItem(item);

                                        return (
                                            <Fragment key={item.id}>
                                                <tr className="group hover:bg-slate-800/10">
                                                    <td className="px-4 py-3 text-slate-400 text-xs uppercase tracking-wider">{item.item_type}</td>
                                                    <td className="px-4 py-3">
                                                        <div className="text-white text-sm font-medium flex items-center gap-2">
                                                            <span>{getDisplayDescription(item.description)}</span>
                                                            {isIncluded && (
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                                                                    Included
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <select
                                                            disabled={savingConditionId === item.id}
                                                            className="w-full bg-slate-900 border border-slate-700 hover:border-slate-600 focus:border-blue-500 rounded-lg px-2.5 py-1.5 text-slate-200 text-xs focus:ring-2 focus:ring-blue-500/40 outline-none transition-colors disabled:opacity-60 cursor-pointer"
                                                            value={item.condition || ''}
                                                            onChange={(e) => saveItemCondition(item, e.target.value)}
                                                        >
                                                            <option value="">-- None --</option>
                                                            {item.condition && !CONDITION_OPTIONS.includes(item.condition) && (
                                                                <option value={item.condition}>{item.condition}</option>
                                                            )}
                                                            {CONDITION_OPTIONS.map((opt) => (
                                                                <option key={opt} value={opt}>{opt}</option>
                                                            ))}
                                                        </select>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {!isIncluded ? (
                                                            <select
                                                                disabled={savingCategoryId === item.id}
                                                                className={`w-full bg-slate-900 border rounded-lg px-2.5 py-1.5 text-xs focus:ring-2 focus:ring-blue-500/40 outline-none transition-colors disabled:opacity-60 cursor-pointer ${
                                                                    item.category === 'Required'
                                                                        ? 'border-blue-500/50 text-blue-300'
                                                                        : item.category === 'Recommendation'
                                                                            ? 'border-amber-500/50 text-amber-300'
                                                                            : 'border-slate-700 hover:border-slate-600 text-slate-200'
                                                                }`}
                                                                value={item.category || ''}
                                                                onChange={(e) => saveItemCategory(item, e.target.value)}
                                                            >
                                                                <option value="">-- None --</option>
                                                                {item.category && !CATEGORY_OPTIONS.includes(item.category) && (
                                                                    <option value={item.category}>{item.category}</option>
                                                                )}
                                                                {CATEGORY_OPTIONS.map((opt) => (
                                                                    <option key={opt} value={opt}>{opt}</option>
                                                                ))}
                                                            </select>
                                                        ) : (
                                                            <span className="text-slate-600 text-xs">-</span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                        {!isOrderPaid ? (
                                                            <input
                                                                type="number"
                                                                min="0.01"
                                                                step="any"
                                                                disabled={savingQtyId === item.id}
                                                                className="w-20 bg-slate-900 border border-slate-700 hover:border-slate-600 focus:border-blue-500 rounded-lg px-2 py-1.5 text-slate-200 text-sm text-center focus:ring-2 focus:ring-blue-500/40 outline-none transition-colors disabled:opacity-60"
                                                                value={qtyDrafts[item.id] !== undefined ? qtyDrafts[item.id] : item.quantity}
                                                                onChange={(e) => setQtyDrafts(prev => ({ ...prev, [item.id]: e.target.value }))}
                                                                onBlur={(e) => saveItemQuantity(item, e.target.value)}
                                                                onKeyDown={(e) => {
                                                                    if (e.key === 'Enter') {
                                                                        e.currentTarget.blur();
                                                                    } else if (e.key === 'Escape') {
                                                                        setQtyDrafts(prev => {
                                                                            const next = { ...prev };
                                                                            delete next[item.id];
                                                                            return next;
                                                                        });
                                                                        e.currentTarget.blur();
                                                                    }
                                                                }}
                                                            />
                                                        ) : (
                                                            <span className="text-slate-300 text-sm">{item.quantity}</span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 text-right text-sm">
                                                        {isIncluded ? (
                                                            <span className="text-emerald-400 font-semibold text-xs">INCLUDED</span>
                                                        ) : (
                                                            <span className="text-slate-300">₱{parseFloat(item.unit_price).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 text-right text-sm font-semibold">
                                                        {isIncluded ? (
                                                            <span className="text-emerald-400 text-xs font-semibold">₱0.00</span>
                                                        ) : (
                                                            <span className="text-white">₱{parseFloat(item.total_price).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        {!isOrderPaid ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => deleteItem(item)}
                                                                className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all cursor-pointer"
                                                                title="Remove item"
                                                            >
                                                                <TrashIcon className="h-4 w-4" />
                                                            </button>
                                                        ) : (
                                                            <span
                                                                className="p-1.5 text-slate-600 inline-block cursor-not-allowed"
                                                                title="Items cannot be removed once the job order is paid"
                                                            >
                                                                <LockClosedIcon className="h-4 w-4" />
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>

                                                {/* Inclusions under this service */}
                                                {catalogInclusions.map((inc, iIdx) => (
                                                    <tr key={`inc_${item.id}_${iIdx}`} className="bg-slate-900/40 text-xs border-b border-slate-800/50">
                                                        <td className="px-4 py-2 text-slate-500 text-[11px] uppercase tracking-wider pl-8 flex items-center gap-1">
                                                            <span className="text-slate-600">↳</span>
                                                            <span>{inc.item_type || 'Inclusion'}</span>
                                                        </td>
                                                        <td className="px-4 py-2">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-slate-300 font-medium">{inc.name}</span>
                                                                <span className="px-2 py-0.2 rounded text-[9px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                                                    Package Inclusion
                                                                </span>
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-2 text-slate-600">-</td>
                                                        <td className="px-4 py-2 text-slate-600">-</td>
                                                        <td className="px-4 py-2 text-center text-slate-400">{inc.quantity}</td>
                                                        <td className="px-4 py-2 text-right text-emerald-400/90 font-medium text-xs">INCLUDED</td>
                                                        <td className="px-4 py-2 text-right text-emerald-400/90 font-semibold text-xs">₱0.00</td>
                                                        <td className="px-4 py-2"></td>
                                                    </tr>
                                                ))}
                                            </Fragment>
                                        );
                                    })}

                                    {/* Inline Add Item Row */}
                                    {!isOrderPaid ? (
                                        <tr className="bg-slate-800/30">
                                        <td className="px-4 py-3">
                                            <select
                                                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                                value={newItem.item_type}
                                                onChange={(e) => {
                                                    setNewItem({
                                                        ...newItem,
                                                        item_type: e.target.value,
                                                        inventory_id: '',
                                                        service_id: '',
                                                        description: '',
                                                        unit_price: 0
                                                    });
                                                    setDescSearch('');
                                                    setIsDescOpen(false);
                                                }}
                                            >
                                                <option value="">-- Select Type --</option>
                                                {itemTypes.map(t => (
                                                    <option key={t.id} value={t.name}>{t.name}</option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className="px-4 py-3 relative">
                                            {newItem.item_type ? (() => {
                                                const filteredInv = inventory.filter(i =>
                                                    i.type && i.type.toLowerCase() === newItem.item_type.toLowerCase()
                                                );
                                                const filteredSrv = servicesList.filter(s =>
                                                    s.type && s.type.toLowerCase() === newItem.item_type.toLowerCase()
                                                );
                                                const hasOptions = filteredInv.length > 0 || filteredSrv.length > 0;

                                                if (!hasOptions) {
                                                    return (
                                                        <input
                                                            type="text"
                                                            placeholder={`No items or services tagged as "${newItem.item_type}" — type manually`}
                                                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none placeholder-slate-600"
                                                            value={newItem.description}
                                                            onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
                                                            onKeyDown={(e) => e.key === 'Enter' && addItem(e)}
                                                        />
                                                    );
                                                }

                                                const query = (descSearch || '').trim().toLowerCase();

                                                const searchFilteredSrv = filteredSrv.filter(s => {
                                                    if (!query) return true;
                                                    const nameMatch = s.name && s.name.toLowerCase().includes(query);
                                                    const keyMatch = s.keyword && s.keyword.toLowerCase().includes(query);
                                                    const codeMatch = s.code && s.code.toLowerCase().includes(query);
                                                    return nameMatch || keyMatch || codeMatch;
                                                });

                                                const searchFilteredInv = filteredInv.filter(i => {
                                                    if (!query) return true;
                                                    const nameMatch = i.name && i.name.toLowerCase().includes(query);
                                                    const keyMatch = i.keyword && i.keyword.toLowerCase().includes(query);
                                                    const partMatch = i.part_number && i.part_number.toLowerCase().includes(query);
                                                    return nameMatch || keyMatch || partMatch;
                                                });

                                                const totalResults = searchFilteredSrv.length + searchFilteredInv.length;

                                                return (
                                                    <div className="relative" ref={descDropdownRef}>
                                                        <div className="relative flex items-center">
                                                            <input
                                                                type="text"
                                                                className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-3 pr-16 py-2 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none placeholder-slate-500"
                                                                placeholder={`Search ${newItem.item_type} by keyword or description...`}
                                                                value={descSearch !== '' ? descSearch : (newItem.description || '')}
                                                                onFocus={() => setIsDescOpen(true)}
                                                                onClick={() => setIsDescOpen(true)}
                                                                onChange={(e) => {
                                                                    const val = e.target.value;
                                                                    setDescSearch(val);
                                                                    setNewItem(prev => ({
                                                                        ...prev,
                                                                        description: val,
                                                                        inventory_id: '',
                                                                        service_id: ''
                                                                    }));
                                                                    setIsDescOpen(true);
                                                                }}
                                                                onKeyDown={(e) => {
                                                                    if (e.key === 'Enter') {
                                                                        if (isDescOpen && totalResults === 1) {
                                                                            e.preventDefault();
                                                                            if (searchFilteredSrv.length === 1) {
                                                                                selectItem('srv', searchFilteredSrv[0]);
                                                                            } else {
                                                                                selectItem('inv', searchFilteredInv[0]);
                                                                            }
                                                                        } else if (!isDescOpen && newItem.description) {
                                                                            addItem(e);
                                                                        }
                                                                    } else if (e.key === 'Escape') {
                                                                        setIsDescOpen(false);
                                                                    }
                                                                }}
                                                            />
                                                            <div className="absolute right-2 flex items-center gap-1">
                                                                {(descSearch || newItem.description) && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setDescSearch('');
                                                                            setNewItem(prev => ({
                                                                                ...prev,
                                                                                inventory_id: '',
                                                                                service_id: '',
                                                                                description: '',
                                                                                unit_price: 0
                                                                            }));
                                                                            setIsDescOpen(true);
                                                                        }}
                                                                        className="p-1 text-slate-500 hover:text-slate-300 transition-colors"
                                                                        title="Clear"
                                                                    >
                                                                        <XMarkIcon className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setIsDescOpen(!isDescOpen)}
                                                                    className="p-1 text-slate-400 hover:text-white transition-colors"
                                                                >
                                                                    <ChevronUpDownIcon className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </div>

                                                        {isDescOpen && (
                                                            <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl max-h-64 overflow-y-auto">
                                                                {totalResults === 0 ? (
                                                                    <div className="p-3 text-xs text-slate-400 text-center">
                                                                        No items matching &quot;{descSearch}&quot;.
                                                                        <div className="text-[11px] text-slate-500 mt-1">Press Enter or click Add to use manual text.</div>
                                                                    </div>
                                                                ) : (
                                                                    <div className="py-1 divide-y divide-slate-800">
                                                                        {searchFilteredSrv.length > 0 && (
                                                                            <div>
                                                                                <div className="px-3 py-1.5 bg-slate-800/60 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                                                                    Services / Labor Operations
                                                                                </div>
                                                                                {searchFilteredSrv.map(s => {
                                                                                    const isSelected = newItem.service_id && String(newItem.service_id) === String(s.id);
                                                                                    return (
                                                                                        <div
                                                                                            key={`srv_${s.id}`}
                                                                                            onClick={() => selectItem('srv', s)}
                                                                                            className={`px-3 py-2 cursor-pointer flex items-center justify-between transition-colors ${
                                                                                                isSelected ? 'bg-blue-600/20 text-blue-300' : 'hover:bg-slate-800 text-white'
                                                                                            }`}
                                                                                        >
                                                                                            <div className="flex items-center gap-2 overflow-hidden pr-2">
                                                                                                <span className="text-sm font-medium truncate">{s.name}</span>
                                                                                                {s.keyword && (
                                                                                                    <span className="px-1.5 py-0.5 rounded bg-blue-500/10 border border-blue-500/30 text-blue-400 text-[11px] font-mono flex-shrink-0">
                                                                                                        [{s.keyword}]
                                                                                                    </span>
                                                                                                )}
                                                                                            </div>
                                                                                            <span className="text-xs font-semibold text-slate-300 flex-shrink-0">
                                                                                                ₱{parseFloat(s.price).toLocaleString()}
                                                                                            </span>
                                                                                        </div>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        )}

                                                                        {searchFilteredInv.length > 0 && (
                                                                            <div>
                                                                                <div className="px-3 py-1.5 bg-slate-800/60 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                                                                    Inventory Items
                                                                                </div>
                                                                                {searchFilteredInv.map(i => {
                                                                                    const isSelected = newItem.inventory_id && String(newItem.inventory_id) === String(i.id);
                                                                                    const cost = parseFloat(i.unit_price) || 0;
                                                                                    const markup = parseFloat(i.markup_rate) || 0;
                                                                                    const sellPrice = i.selling_price !== undefined && i.selling_price !== null
                                                                                        ? parseFloat(i.selling_price)
                                                                                        : (cost * (1 + markup / 100));
                                                                                    return (
                                                                                        <div
                                                                                            key={`inv_${i.id}`}
                                                                                            onClick={() => selectItem('inv', i)}
                                                                                            className={`px-3 py-2 cursor-pointer flex items-center justify-between transition-colors ${
                                                                                                isSelected ? 'bg-blue-600/20 text-blue-300' : 'hover:bg-slate-800 text-white'
                                                                                            }`}
                                                                                        >
                                                                                            <div className="flex items-center gap-2 overflow-hidden pr-2">
                                                                                                <span className="text-sm font-medium truncate">{i.name}</span>
                                                                                                {i.keyword && (
                                                                                                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/30 text-indigo-400 text-[11px] font-mono flex-shrink-0">
                                                                                                        [{i.keyword}]
                                                                                                    </span>
                                                                                                )}
                                                                                            </div>
                                                                                            <div className="text-right flex-shrink-0 ml-2">
                                                                                                <span className="text-xs font-semibold text-white block">
                                                                                                    ₱{sellPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                                                </span>
                                                                                                {markup > 0 && (
                                                                                                    <span className="text-[10px] text-emerald-400 block font-medium">
                                                                                                        +{markup}%
                                                                                                    </span>
                                                                                                )}
                                                                                                <span className="text-[10px] text-slate-400 block">
                                                                                                    Stock: {i.stock_quantity}
                                                                                                </span>
                                                                                            </div>
                                                                                        </div>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })() : (
                                                <input
                                                    type="text"
                                                    placeholder="Select a type first"
                                                    disabled
                                                    className="w-full bg-slate-800/50 border border-slate-700 rounded-lg px-3 py-2 text-slate-600 text-sm outline-none cursor-not-allowed"
                                                />
                                            )}
                                        </td>
                                        <td className="px-4 py-3">
                                            <select
                                                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none cursor-pointer"
                                                value={newItem.condition}
                                                onChange={(e) => setNewItem({ ...newItem, condition: e.target.value })}
                                            >
                                                <option value="">-- Condition --</option>
                                                {CONDITION_OPTIONS.map((opt) => (
                                                    <option key={opt} value={opt}>{opt}</option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className="px-4 py-3">
                                            <select
                                                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none cursor-pointer"
                                                value={newItem.category}
                                                onChange={(e) => setNewItem({ ...newItem, category: e.target.value })}
                                            >
                                                <option value="">-- Category --</option>
                                                {CATEGORY_OPTIONS.map((opt) => (
                                                    <option key={opt} value={opt}>{opt}</option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className="px-4 py-3">
                                            <input
                                                type="number"
                                                min="1"
                                                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-white text-sm text-center focus:ring-2 focus:ring-blue-500 outline-none"
                                                value={newItem.quantity}
                                                onChange={(e) => setNewItem({ ...newItem, quantity: e.target.value })}
                                                onKeyDown={(e) => e.key === 'Enter' && addItem(e)}
                                            />
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="relative">
                                                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-500 text-sm">₱</span>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    className="w-full pl-6 pr-2 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white text-sm text-right focus:ring-2 focus:ring-blue-500 outline-none"
                                                    value={newItem.unit_price}
                                                    onChange={(e) => setNewItem({ ...newItem, unit_price: e.target.value })}
                                                    onKeyDown={(e) => e.key === 'Enter' && addItem(e)}
                                                    disabled={!!newItem.inventory_id}
                                                />
                                            </div>
                                        </td>
                                        <td className="px-4 py-3 text-right text-emerald-400 font-bold text-sm">
                                            ₱{((parseFloat(newItem.unit_price) || 0) * (parseInt(newItem.quantity) || 1)).toLocaleString()}
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            <button
                                                type="button"
                                                onClick={addItem}
                                                disabled={updating || !newItem.description}
                                                className="p-1.5 bg-blue-600/20 text-blue-400 hover:bg-blue-600/40 rounded-lg transition-all disabled:opacity-50"
                                                title="Add Item (Enter)"
                                            >
                                                <PlusIcon className="h-4 w-4" />
                                            </button>
                                        </td>
                                    </tr>
                                    ) : (
                                        <tr className="bg-slate-900/40 border-t border-slate-800/60">
                                            <td colSpan="8" className="px-4 py-3 text-center">
                                                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-medium">
                                                    <LockClosedIcon className="h-3.5 w-3.5" />
                                                    <span>Job Order is fully paid. Items cannot be added or removed.</span>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Package Inclusions Notification Banner */}
                        {selectedServiceInclusions.length > 0 && (
                            <div className="p-3.5 bg-blue-950/30 border border-blue-500/30 rounded-xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-blue-200">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <SparklesIcon className="h-4 w-4 text-blue-400" />
                                        <span className="font-bold text-white">Service Package Inclusions Detected:</span>
                                        <span className="px-2 py-0.5 bg-blue-600/30 border border-blue-500/40 text-blue-300 rounded font-semibold text-[11px]">
                                            {selectedServiceInclusions.length} items
                                        </span>
                                    </div>
                                    <p className="text-slate-300 text-[11px] mt-1">
                                        Covered by service price (Php 0.00 extra charge): {selectedServiceInclusions.map(i => `${i.quantity}x ${i.name}`).join(', ')}
                                    </p>
                                </div>
                                <label className="flex items-center gap-2 cursor-pointer font-semibold text-white flex-shrink-0 bg-blue-900/40 hover:bg-blue-900/60 px-3 py-1.5 rounded-lg border border-blue-500/40 transition-colors text-xs">
                                    <input
                                        type="checkbox"
                                        checked={includePackageItems}
                                        onChange={(e) => setIncludePackageItems(e.target.checked)}
                                        className="h-4 w-4 rounded bg-slate-800 border-slate-700 text-blue-600 cursor-pointer"
                                    />
                                    <span>Add included items to invoice</span>
                                </label>
                            </div>
                        )}
                    </div>
                </div>

                {/* Sidebar */}
                <div className="space-y-6">
                    <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl space-y-6">
                        <div>
                            <p className="text-slate-500 text-xs font-bold uppercase tracking-wider mb-3">Vehicle</p>
                            <div className="flex items-center space-x-3">
                                <div className="h-10 w-10 bg-slate-800 rounded-lg flex items-center justify-center text-slate-400">
                                    <TruckIcon className="h-5 w-5" />
                                </div>
                                <div>
                                    <p className="text-white font-bold">{order.vehicle?.plate_number}</p>
                                    <p className="text-slate-400 text-xs">{order.vehicle?.brand} {order.vehicle?.model}</p>
                                </div>
                            </div>
                        </div>

                        <div>
                            <p className="text-slate-500 text-xs font-bold uppercase tracking-wider mb-3">Customer</p>
                            <div className="flex items-center space-x-3">
                                <div className="h-10 w-10 bg-slate-800 rounded-lg flex items-center justify-center text-slate-400">
                                    <UserIcon className="h-5 w-5" />
                                </div>
                                <div>
                                    <p className="text-white font-bold">{order.customer?.full_name}</p>
                                    <p className="text-slate-400 text-xs">{order.customer?.contact_number}</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl space-y-4">
                        <div className="flex items-center justify-between">
                            <span className="flex items-center text-slate-400 text-sm">
                                <ClockIcon className="h-4 w-4 mr-2" />
                                Promised
                            </span>
                            <span className="text-white text-sm font-medium">
                                {order.promised_at ? new Date(order.promised_at).toLocaleDateString() : 'No date set'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="flex items-center text-slate-400 text-sm">
                                <CurrencyDollarIcon className="h-4 w-4 mr-2" />
                                Estimated
                            </span>
                            <span className="text-white text-sm font-bold">
                                ₱{order.estimated_cost?.toLocaleString() || '0.00'}
                            </span>
                        </div>
                        {order.actual_cost > 0 && (
                            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
                                <span className="flex items-center text-slate-300 text-sm">
                                    <CurrencyDollarIcon className="h-4 w-4 mr-2 text-slate-400" />
                                    Actual Cost
                                </span>
                                <span className="text-white text-sm font-bold">
                                    ₱{parseFloat(order.actual_cost).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        )}

                        {/* Payment Information */}
                        <div className="pt-4 border-t border-slate-800 space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="flex items-center text-slate-400 text-sm">
                                    <BanknotesIcon className="h-4 w-4 mr-2" />
                                    Payment Status
                                </span>
                                {order.payment_status === 'paid' ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                        <CheckCircleIcon className="h-3 w-3 mr-1" />
                                        Paid
                                    </span>
                                ) : order.payment_status === 'partial' ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                        Partial
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-slate-800 text-slate-400 border border-slate-700">
                                        Unpaid
                                    </span>
                                )}
                            </div>

                            {parseFloat(order.discount || 0) > 0 && (
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-slate-400">Discount Applied</span>
                                    <span className="text-emerald-400 font-semibold">
                                        -₱{parseFloat(order.discount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                </div>
                            )}

                            <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-400">Amount Paid</span>
                                <span className="text-emerald-400 font-bold text-sm">
                                    ₱{parseFloat(order.amount_paid || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>

                            <div className="flex items-center justify-between text-xs pt-2.5 border-t border-slate-800/80">
                                <span className="text-slate-400 font-medium">Balance Due</span>
                                <span className={`font-bold text-sm ${order.payment_status === 'paid' ? 'text-emerald-400' : 'text-amber-400'}`}>
                                    {order.payment_status === 'paid'
                                        ? '₱0.00 (Settled)'
                                        : `₱${Math.max(0, (parseFloat(order.actual_cost || 0) - parseFloat(order.discount || 0) - parseFloat(order.amount_paid || 0))).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                </span>
                            </div>
                        </div>

                        {/* Payment Transactions Breakdown */}
                        {order.payments && order.payments.length > 0 && (
                            <div className="pt-4 border-t border-slate-800">
                                <p className="text-slate-400 text-[11px] font-bold uppercase tracking-wider mb-2.5">
                                    Payment History
                                </p>
                                <div className="space-y-2">
                                    {order.payments.map((p, idx) => (
                                        <div key={p.id || idx} className="bg-slate-800/70 p-2.5 rounded-xl border border-slate-700/60 text-xs">
                                            <div className="flex items-center justify-between font-semibold text-white">
                                                <span>{p.payment_method || 'Cash'}</span>
                                                <span className="text-emerald-400">₱{parseFloat(p.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            </div>
                                            <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                                                <span>{p.payment_date ? new Date(p.payment_date).toLocaleDateString() : 'Recorded'}</span>
                                                {p.reference_number && <span>Ref: {p.reference_number}</span>}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Cancel Invoice Modal */}
            {showCancelModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
                    <div className="bg-slate-900 border border-red-500/30 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
                        <div className="flex items-center justify-between p-6 border-b border-slate-800 bg-red-500/5">
                            <div className="flex items-center space-x-3">
                                <div className="p-2 bg-red-500/10 rounded-xl text-red-400">
                                    <XCircleIcon className="h-6 w-6" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-bold text-white">Cancel Invoice</h3>
                                    <p className="text-xs text-slate-400">Order: {order.order_number}</p>
                                </div>
                            </div>
                            <button onClick={() => setShowCancelModal(false)} className="text-slate-500 hover:text-white">
                                <XMarkIcon className="h-6 w-6" />
                            </button>
                        </div>
                        <form onSubmit={handleCancelInvoice} className="p-6 space-y-4">
                            <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-300 space-y-1">
                                <p className="font-semibold text-white">⚠️ Cancellation Notice:</p>
                                <p>Cancelling will mark this invoice as CANCELLED/VOID. Any parts allocated will be automatically returned to inventory stock.</p>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-400 uppercase mb-2">
                                    Cancellation Reason <span className="text-red-400">*</span>
                                </label>
                                <select
                                    value={cancelReasonCategory}
                                    onChange={(e) => {
                                        setCancelReasonCategory(e.target.value);
                                        if (e.target.value !== 'Other') {
                                            setCancelReason(e.target.value);
                                        } else {
                                            setCancelReason('');
                                        }
                                    }}
                                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-red-500 transition-colors"
                                >
                                    <option value="Customer Request / Decided Not to Proceed">Customer Request / Decided Not to Proceed</option>
                                    <option value="Duplicate or Incorrect Job Order">Duplicate or Incorrect Job Order</option>
                                    <option value="Parts Unavailable / Supplier Delay">Parts Unavailable / Supplier Delay</option>
                                    <option value="Quotation Rejected by Customer">Quotation Rejected by Customer</option>
                                    <option value="Vehicle Transferred / Work Rescheduled">Vehicle Transferred / Work Rescheduled</option>
                                    <option value="Other">Other (Specify below)</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-400 uppercase mb-2">
                                    Reason Notes / Details
                                </label>
                                <textarea
                                    rows="3"
                                    value={cancelReason}
                                    onChange={(e) => setCancelReason(e.target.value)}
                                    placeholder="Explain why this invoice is being cancelled..."
                                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-red-500 transition-colors"
                                    required
                                />
                            </div>

                            <div className="pt-4 border-t border-slate-800 flex justify-end space-x-3">
                                <button
                                    type="button"
                                    onClick={() => setShowCancelModal(false)}
                                    className="px-5 py-2.5 text-sm font-semibold text-slate-400 hover:text-white transition-colors"
                                >
                                    Keep Active
                                </button>
                                <button
                                    type="submit"
                                    disabled={cancelling}
                                    className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-red-600/20 disabled:opacity-50"
                                >
                                    {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {/* Delete Item Confirmation Modal */}
            {itemToDelete && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
                        <div className="flex items-center space-x-3 text-red-400">
                            <div className="p-2.5 bg-red-500/10 border border-red-500/20 rounded-xl">
                                <TrashIcon className="h-6 w-6" />
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-white">Remove Item</h3>
                                <p className="text-xs text-slate-400">Confirm removal from Job Order</p>
                            </div>
                        </div>

                        <div className="p-4 bg-slate-950/60 rounded-xl border border-slate-800/80 space-y-2 text-sm">
                            <div className="flex justify-between items-center text-slate-300">
                                <span className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Item</span>
                                <span className="font-semibold text-white">{itemToDelete.description}</span>
                            </div>
                            <div className="flex justify-between items-center text-slate-300">
                                <span className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Type</span>
                                <span className="capitalize text-slate-300">{itemToDelete.item_type}</span>
                            </div>
                            <div className="flex justify-between items-center text-slate-300">
                                <span className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Qty & Price</span>
                                <span className="font-medium text-slate-200">
                                    {itemToDelete.quantity} × ₱{parseFloat(itemToDelete.unit_price).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="border-t border-slate-800 pt-2 flex justify-between items-center font-bold">
                                <span className="text-slate-400 text-xs uppercase tracking-wider">Total</span>
                                <span className="text-emerald-400">
                                    ₱{parseFloat(itemToDelete.total_price).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>

                        <p className="text-xs text-slate-400">
                            Removing this item will automatically restore associated stock back to inventory and recalculate the job order total.
                        </p>

                        <div className="pt-2 flex justify-end space-x-3">
                            <button
                                type="button"
                                disabled={deletingItem}
                                onClick={() => setItemToDelete(null)}
                                className="px-4 py-2 text-sm font-semibold text-slate-400 hover:text-white transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={deletingItem}
                                onClick={confirmDeleteItem}
                                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-red-600/20 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                            >
                                {deletingItem ? (
                                    <>
                                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                        <span>Removing...</span>
                                    </>
                                ) : (
                                    'Remove Item'
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default JobOrderDetails;
