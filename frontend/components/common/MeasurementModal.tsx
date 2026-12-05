'use client';

import { useState, useEffect, useRef } from 'react';
import { bookingsApi, customerMeasurementProfilesApi } from '@/lib/api';
import type { MeasurementTemplateField, CustomerMeasurementProfile } from '@/lib/api';
import { getImageUrl } from '@/lib/imageHelper';
import { toast } from '@/lib/toast';
import { useAlerts } from '@/lib/useAlerts';
import { AlertBanner } from './AlertBanner';

/**
 * Resolve the measurement template fields for a product.
 * The backend now returns `measurement_template_fields` on each booking product,
 * which is the JSONB array of { key, label, group? } from the measurement_templates table.
 */
export function getTemplateFields(product: any): MeasurementTemplateField[] | null {
  const fields = product?.measurement_template_fields;
  if (!fields) return null;
  if (typeof fields === 'string') {
    try { return JSON.parse(fields); } catch { return null; }
  }
  if (Array.isArray(fields)) return fields;
  return null;
}

// ─── Profile Dropdown (custom — supports images) ─────────────────────────────

function ProfileDropdown({
  profiles,
  selectedId,
  onSelect,
  typeName,
}: {
  profiles: CustomerMeasurementProfile[];
  selectedId: number | null;
  onSelect: (profileId: number | null) => void;
  typeName: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close on click outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  const selected = selectedId != null ? profiles.find(p => p.id === selectedId) : null;

  return (
    <div className="mb-4">
      <label className="block text-xs font-medium text-gray-500 mb-1">Use previous measurements</label>
      <div ref={dropdownRef} className="relative">
        {/* Trigger button */}
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="w-full flex items-center justify-between px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 text-left"
        >
          {selected ? (
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 bg-gray-100 rounded overflow-hidden flex-shrink-0">
                {selected.sourceProductImage ? (
                  <img src={getImageUrl(selected.sourceProductImage)!} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs">👔</div>
                )}
              </div>
              <span className="truncate">
                {selected.sourceProductName || typeName}
                {selected.sourceProductCode ? ` (${selected.sourceProductCode})` : ''}
                {selected.sourceSize ? ` · ${selected.sourceSize}` : ''}
                {' — '}
                {new Date(selected.createdAt).toLocaleDateString('en-GB')}
              </span>
            </div>
          ) : (
            <span className="text-gray-500">Enter new measurements</span>
          )}
          <svg className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {/* Dropdown panel */}
        {isOpen && (
          <div className="absolute z-30 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
            {/* "Enter new" option */}
            <button
              type="button"
              onClick={() => { onSelect(null); setIsOpen(false); }}
              className={`w-full px-3 py-2 text-left text-sm hover:bg-gray-50 flex items-center gap-2 ${selectedId == null ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700'}`}
            >
              <div className="w-8 h-8 bg-gray-100 rounded flex items-center justify-center flex-shrink-0">
                <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
              </div>
              <span>Enter new measurements</span>
            </button>

            {/* Profile options */}
            {profiles.map(profile => {
              const isSelected = selectedId === profile.id;
              // Build measurement preview string
              const measurementEntries = Object.entries(profile.measurements || {});
              const preview = measurementEntries
                .filter(([, v]) => v !== '' && v != null)
                .slice(0, 4)
                .map(([k, v]) => `${k}: ${v}`)
                .join(' | ');

              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => { onSelect(profile.id); setIsOpen(false); }}
                  className={`w-full px-3 py-2.5 text-left hover:bg-gray-50 flex items-start gap-3 border-t border-gray-100 ${isSelected ? 'bg-blue-50' : ''}`}
                >
                  {/* Product photo */}
                  <div className="w-10 h-12 bg-gray-100 rounded overflow-hidden flex-shrink-0">
                    {profile.sourceProductImage ? (
                      <img src={getImageUrl(profile.sourceProductImage)!} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <span className="text-lg">👔</span>
                      </div>
                    )}
                  </div>

                  {/* Product info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-sm font-medium text-gray-900 truncate">
                        {profile.sourceProductName || typeName}
                      </span>
                      {isSelected && (
                        <svg className="w-4 h-4 text-blue-600 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                        </svg>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {profile.sourceProductCode ? `Code: ${profile.sourceProductCode}` : ''}
                      {profile.sourceSize ? ` · Size: ${profile.sourceSize}` : ''}
                      {' — '}
                      {new Date(profile.createdAt).toLocaleDateString('en-GB')}
                    </p>
                    {preview && (
                      <p className="text-xs text-gray-400 mt-0.5 truncate">{preview}</p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected indicator + clear */}
      {selectedId != null && (
        <div className="flex items-center justify-between mt-1">
          <p className="text-xs text-blue-600">Using previous measurements</p>
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="text-xs text-red-500 hover:text-red-700 underline"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface MeasurementModalProps {
  /**
   * 'confirm' — post-payment modal that collects measurements for all products at once.
   * 'edit'    — single-product modal for editing saved measurements.
   */
  mode: 'confirm' | 'edit';

  bookingId: number;
  booking: any;

  // 'confirm' mode: all non-cancelled products
  products?: any[];

  // 'edit' mode: single selected product
  selectedProduct?: any;

  // Shared state (lives in parent across modal open/close cycles — loaded from server)
  measurements: { [key: string]: any };
  specialRequirements: { [key: string]: string };
  onMeasurementsChange: (updated: { [key: string]: any }) => void;
  onSpecialRequirementsChange: (updated: { [key: string]: string }) => void;

  // 'edit' mode: locking flags
  isProductRefunded?: (productId: number) => boolean;

  onClose: () => void;
  onSaved: () => void; // Parent calls fetchBooking() here
}

// ─── MeasurementModal ─────────────────────────────────────────────────────────

export function MeasurementModal({
  mode,
  bookingId,
  booking,
  products = [],
  selectedProduct,
  measurements,
  specialRequirements,
  onMeasurementsChange,
  onSpecialRequirementsChange,
  isProductRefunded,
  onClose,
  onSaved,
}: MeasurementModalProps) {
  // ── Internal state (confirm mode) ──────────────────────────────────────────
  const [measurementErrors, setMeasurementErrors] = useState<{ [key: string]: string }>({});
  const { alerts, addAlert, removeAlert, clearAlerts } = useAlerts();

  // ── Internal state (edit mode) ─────────────────────────────────────────────
  const [editingMeasurements, setEditingMeasurements] = useState<{ [key: string]: string }>(
    () => {
      if (mode === 'edit' && selectedProduct) {
        const from = selectedProduct.booked_from || booking?.booked_from;
        const to = selectedProduct.booked_to || booking?.booked_to;
        const key = `${selectedProduct.id}_${from}_${to}`;
        return { ...(measurements[key] || measurements[selectedProduct.id] || {}) };
      }
      return {};
    },
  );
  const [editingSpecialRequirements, setEditingSpecialRequirements] = useState<string>(() => {
    if (mode === 'edit' && selectedProduct) {
      const from = selectedProduct.booked_from || booking?.booked_from;
      const to = selectedProduct.booked_to || booking?.booked_to;
      const key = `${selectedProduct.id}_${from}_${to}`;
      return specialRequirements[key] || '';
    }
    return '';
  });

  // ── Helpers ────────────────────────────────────────────────────────────────

  function uniqueKey(product: any): string {
    const from = product.booked_from || booking?.booked_from;
    const to = product.booked_to || booking?.booked_to;
    return `${product.id}_${from}_${to}`;
  }

  // Confirm mode: accepts any text input for measurement fields
  function handleMeasurementChange(key: string, field: string, value: string) {
    setMeasurementErrors(prev => ({ ...prev, [`${key}-${field}`]: '' }));
    onMeasurementsChange({
      ...measurements,
      [key]: { ...(measurements[key] || {}), [field]: value },
    });
  }

  // Edit mode: accepts any text input and updates local draft only (not parent)
  function handleEditMeasurementChange(field: string, value: string) {
    setEditingMeasurements(prev => ({ ...prev, [field]: value }));
  }

  // ── Past measurement profiles (repeat customer) ───────────────────────────

  const [pastProfiles, setPastProfiles] = useState<Record<string, CustomerMeasurementProfile[]>>({});
  const [selectedProfilePerProduct, setSelectedProfilePerProduct] = useState<Record<string, number | null>>({});
  const [applySameToAll, setApplySameToAll] = useState<Record<string, boolean>>({});
  const [hasLoadedProfiles, setHasLoadedProfiles] = useState(false);

  // Fetch past profiles when modal opens (if a user is linked)
  useEffect(() => {
    const userId = booking?.user?.id;
    if (!userId || hasLoadedProfiles) return;
    customerMeasurementProfilesApi.getByUserId(userId)
      .then(res => {
        setPastProfiles(res.data.profiles || {});
        setHasLoadedProfiles(true);
      })
      .catch(() => {
        // Silent fail — past profiles are optional
        setHasLoadedProfiles(true);
      });
  }, [booking?.user?.id, hasLoadedProfiles]);

  // Check if we have any past profiles at all
  const hasPastProfiles = Object.keys(pastProfiles).length > 0;

  // Get past profiles matching a product — first by exact name, then by measurement template ID.
  // This handles cases where the product name differs from the stored profile's type name
  // (e.g., "Lehenga" vs "Vintage Lehenga") but they share the same measurement template.
  function getMatchingProfiles(product: any): CustomerMeasurementProfile[] {
    // 1. Exact name match (fast path)
    const byName = pastProfiles[product.name];
    if (byName && byName.length > 0) return byName;

    // 2. Match by measurement_template_id across all profile groups
    const templateId = product.measurement_template_id;
    if (templateId != null) {
      const matched: CustomerMeasurementProfile[] = [];
      for (const profiles of Object.values(pastProfiles)) {
        for (const profile of profiles) {
          if (profile.measurementTemplateId != null && Number(profile.measurementTemplateId) === Number(templateId)) {
            matched.push(profile);
          }
        }
      }
      if (matched.length > 0) return matched;
    }

    return [];
  }

  // When user selects a past profile from dropdown for a specific product
  function handleProfileSelect(productKey: string, product: any, profileId: number | null) {
    setSelectedProfilePerProduct(prev => ({ ...prev, [productKey]: profileId }));

    if (profileId === null) {
      // "Enter new" — clear fields
      onMeasurementsChange({
        ...measurements,
        [productKey]: {},
      });
      return;
    }

    // Find the selected profile and populate fields
    const matching = getMatchingProfiles(product);
    const selected = matching.find(p => p.id === profileId);
    if (!selected) return;

    onMeasurementsChange({
      ...measurements,
      [productKey]: { ...selected.measurements },
    });
  }

  // "Apply same to all" — sync first product's measurements to all others in the same group
  function handleApplySameToAll(typeName: string, checked: boolean, groupedProducts: any[]) {
    setApplySameToAll(prev => ({ ...prev, [typeName]: checked }));
    if (checked && groupedProducts.length > 1) {
      const firstKey = uniqueKey(groupedProducts[0]);
      const firstMeasurements = measurements[firstKey] || {};
      const updated = { ...measurements };
      for (let i = 1; i < groupedProducts.length; i++) {
        updated[uniqueKey(groupedProducts[i])] = { ...firstMeasurements };
      }
      onMeasurementsChange(updated);
    }
  }

  // When editing fields in confirm mode with "apply same" checked, sync to siblings
  function handleMeasurementChangeWithSync(key: string, field: string, value: string, typeName: string, groupedProducts: any[]) {
    const updatedMeasurements = {
      ...measurements,
      [key]: { ...(measurements[key] || {}), [field]: value },
    };

    if (applySameToAll[typeName] && groupedProducts.length > 1) {
      const firstKey = uniqueKey(groupedProducts[0]);
      if (key === firstKey) {
        // Sync the change to all other products in the group
        for (let i = 1; i < groupedProducts.length; i++) {
          const otherKey = uniqueKey(groupedProducts[i]);
          updatedMeasurements[otherKey] = { ...(updatedMeasurements[otherKey] || {}), [field]: value };
        }
      } else {
        // Editing a non-first product — uncheck the "apply same" checkbox
        setApplySameToAll(prev => ({ ...prev, [typeName]: false }));
      }
    }

    setMeasurementErrors(prev => ({ ...prev, [`${key}-${field}`]: '' }));
    onMeasurementsChange(updatedMeasurements);
  }

  // Group products by their name (subcategory / product type)
  function groupProductsByType(productList: any[]): { typeName: string; products: any[] }[] {
    const groups: Record<string, any[]> = {};
    const order: string[] = [];
    for (const product of productList) {
      const typeName = product.name || 'Other';
      if (!groups[typeName]) {
        groups[typeName] = [];
        order.push(typeName);
      }
      groups[typeName].push(product);
    }
    return order.map(typeName => ({ typeName, products: groups[typeName] }));
  }

  /**
   * Find measurement groups from earlier products (across categories) that share
   * the same group name as groups in the current product. Returns a map of
   * groupName → { sourceProductName, measurements } for groups that already
   * have at least one filled-in value.
   */
  function findCopyableGroupsFromAbove(
    currentProduct: any,
    allProductsBefore: any[],
  ): Record<string, { sourceProductName: string; sourceKey: string; fields: string[] }> {
    const currentFields = getTemplateFields(currentProduct);
    if (!currentFields || currentFields.length === 0) return {};

    // Collect group names in the current product
    const currentGroups: Record<string, string[]> = {};
    for (const f of currentFields) {
      const groupName = f.group || '';
      if (!groupName) continue; // Only named groups can be copied
      if (!currentGroups[groupName]) currentGroups[groupName] = [];
      currentGroups[groupName].push(f.key);
    }

    const result: Record<string, { sourceProductName: string; sourceKey: string; fields: string[] }> = {};

    // Walk earlier products (in order) and find ones with matching group names that have data
    for (const prevProduct of allProductsBefore) {
      const prevFields = getTemplateFields(prevProduct);
      if (!prevFields) continue;

      const prevGroups: Record<string, string[]> = {};
      for (const f of prevFields) {
        const gn = f.group || '';
        if (!gn) continue;
        if (!prevGroups[gn]) prevGroups[gn] = [];
        prevGroups[gn].push(f.key);
      }

      const prevKey = uniqueKey(prevProduct);
      const prevMeasurements = measurements[prevKey] || {};

      for (const groupName of Object.keys(currentGroups)) {
        if (result[groupName]) continue; // Already found a source
        if (!prevGroups[groupName]) continue; // Previous product doesn't have this group

        // Check if the previous product has at least one filled value in this group
        const hasFilled = prevGroups[groupName].some(
          fieldKey => prevMeasurements[fieldKey] && String(prevMeasurements[fieldKey]).trim() !== '',
        );
        if (hasFilled) {
          result[groupName] = {
            sourceProductName: prevProduct.name || 'Previous product',
            sourceKey: prevKey,
            fields: prevGroups[groupName],
          };
        }
      }
    }

    return result;
  }

  /**
   * Copy measurements for a specific group from a source product to the current product.
   */
  function copyGroupMeasurements(targetKey: string, sourceKey: string, fields: string[]) {
    const sourceMeasurements = measurements[sourceKey] || {};
    const targetMeasurements = { ...(measurements[targetKey] || {}) };

    for (const field of fields) {
      if (sourceMeasurements[field] !== undefined) {
        targetMeasurements[field] = sourceMeasurements[field];
      }
    }

    onMeasurementsChange({
      ...measurements,
      [targetKey]: targetMeasurements,
    });
  }

  // ── Confirm mode: save all products ───────────────────────────────────────

  async function handleConfirmSave() {
    try {
      clearAlerts();
      const allMeasurements = { ...measurements };
      const specialReqsData: { [key: string]: string } = {};
      products.forEach((product: any) => {
        const key = uniqueKey(product);
        specialReqsData[key] = specialRequirements[key] || '';
      });

      await bookingsApi.update(bookingId, {
        measurements: allMeasurements,
        special_requirements: JSON.stringify(specialReqsData),
      } as any);

      onClose();
      onSaved();
      toast.success('Measurements saved successfully!');
    } catch (error) {
      console.error('Error saving measurements:', error);
      addAlert('Error saving measurements');
    }
  }

  // ── Edit mode: save single product ────────────────────────────────────────

  async function handleEditSave() {
    if (!selectedProduct) return;
    try {
      clearAlerts();
      const key = uniqueKey(selectedProduct);
      const updatedMeasurements = { ...measurements, [key]: editingMeasurements };
      const updatedSpecialReqs = { ...specialRequirements, [key]: editingSpecialRequirements };

      await bookingsApi.update(bookingId, {
        measurements: updatedMeasurements,
        special_requirements: JSON.stringify(updatedSpecialReqs),
      } as any);

      onMeasurementsChange(updatedMeasurements);
      onSpecialRequirementsChange(updatedSpecialReqs);
      onSaved();
      onClose();
      toast.success('Measurements saved successfully!');
    } catch (error: any) {
      console.error('Error saving measurements:', error);
      const msg = error.response?.data?.details || error.response?.data?.error || error.message || 'Unknown error';
      if (error.response?.status === 404) {
        addAlert('Booking not found. Please refresh the page.');
      } else {
        addAlert(`Error saving measurements: ${msg}`);
      }
    }
  }

  // ── Field renderers ────────────────────────────────────────────────────────

  function renderField(key: string, field: string, placeholder: string, value: string, onChange: (v: string) => void, disabled = false) {
    const errKey = `${key}-${field}`;
    return (
      <div key={field}>
        <label className="block text-xs font-medium text-gray-600 mb-1">{placeholder}</label>
        <input
          type="text"
          value={value}
          onChange={e => onChange(e.target.value)}
          disabled={disabled}
          className={`px-3 py-2 border rounded w-full ${measurementErrors[errKey] ? 'border-red-500' : 'border-gray-300'}`}
        />
        {measurementErrors[errKey] && (
          <p className="text-xs text-red-600 mt-1">{measurementErrors[errKey]}</p>
        )}
      </div>
    );
  }

  /**
   * Template-driven measurement field renderer.
   * Groups fields by the optional `group` property and renders each group
   * with a heading + grid of input fields.
   * Returns null if the product has no measurement template (special_requirements only).
   *
   * `copyableGroups` — optional map of groupName → source info for groups whose
   * measurements can be copied from a previously filled product.
   */
  function renderTemplateFields(
    product: any,
    key: string,
    getValue: (field: string) => string,
    onChange: (field: string, value: string) => void,
    disabled = false,
    copyableGroups?: Record<string, { sourceProductName: string; sourceKey: string; fields: string[] }>,
  ) {
    const templateFields = getTemplateFields(product);
    if (!templateFields || templateFields.length === 0) return null;

    // Group fields by their optional group name (empty string = ungrouped)
    const groupOrder: string[] = [];
    const groups: Record<string, MeasurementTemplateField[]> = {};
    for (const field of templateFields) {
      const groupName = field.group || '';
      if (!groups[groupName]) {
        groups[groupName] = [];
        groupOrder.push(groupName);
      }
      groups[groupName].push(field);
    }

    // Strip "(in inches)" from individual labels — it goes on the group heading instead
    const cleanLabel = (label: string) => label.replace(/\s*\(in inches\)\s*/gi, '').trim();

    return (
      <div className="space-y-3">
        {groupOrder.map((groupName) => {
          const copySource = copyableGroups?.[groupName];
          return (
            <div key={groupName || '__ungrouped'}>
              {groupName ? (
                <div className="flex items-center justify-between mt-3 mb-1">
                  <h4 className="text-md font-medium text-gray-700">
                    {groupName} <span className="text-xs font-normal text-gray-400">(in inches)</span>
                  </h4>
                  {copySource && !disabled && (
                    <button
                      type="button"
                      onClick={() => copyGroupMeasurements(key, copySource.sourceKey, copySource.fields)}
                      className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium px-2 py-1 rounded hover:bg-blue-50 transition-colors"
                      title={`Copy ${groupName} measurements from ${copySource.sourceProductName}`}
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                      </svg>
                      Use same as {copySource.sourceProductName}
                    </button>
                  )}
                </div>
              ) : (
                <h4 className="text-xs font-normal text-gray-400 mb-1 mt-3">All measurements in inches</h4>
              )}
              <div className="grid grid-cols-2 gap-3">
                {groups[groupName].map((f) =>
                  renderField(key, f.key, cleanLabel(f.label), getValue(f.key), v => onChange(f.key, v), disabled)
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // ── Render: confirm mode ───────────────────────────────────────────────────

  if (mode === 'confirm') {
    const productGroups = groupProductsByType(products);

    // Build flat ordered list of all products (for cross-category measurement copying)
    const allProductsFlat: any[] = [];
    for (const group of productGroups) {
      for (const product of group.products) {
        allProductsFlat.push(product);
      }
    }

    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 z-50 overflow-y-auto">
        <div className="flex min-h-full items-center justify-center p-4">
          <div className="bg-white rounded-lg p-6 max-w-2xl w-full mx-4 my-8">
            <div className="flex items-center mb-6">
              <svg className="w-8 h-8 text-green-600 mr-3" fill="currentColor" viewBox="0 0 20 20">
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              </svg>
              <h2 className="text-2xl font-bold text-gray-900">Your Payment Has Been Confirmed</h2>
            </div>

            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Confirm your measurements to confirm your order
            </h3>

            {/* Inline alert banner for errors */}
            <AlertBanner alerts={alerts} onDismiss={removeAlert} className="mb-4" />

            {/* Returning customer banner */}
            {hasPastProfiles && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-4">
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-blue-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <div>
                    <p className="text-sm font-medium text-blue-800">Returning Customer!</p>
                    <p className="text-xs text-blue-600">We found measurements from previous bookings. Select from the dropdown to apply them.</p>
                  </div>
                </div>
              </div>
            )}

            {/* Products grouped by subcategory */}
            {productGroups.map(({ typeName, products: groupProducts }) => {
              const showApplySame = groupProducts.length > 1 && !!getTemplateFields(groupProducts[0]);

              return (
                <div key={typeName} className="mb-6">
                  {/* Subcategory header (only when multiple groups exist) */}
                  {productGroups.length > 1 && (
                    <div className="flex items-center gap-2 mb-3">
                      <h4 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
                        {typeName} ({groupProducts.length} {groupProducts.length === 1 ? 'product' : 'products'})
                      </h4>
                      <div className="flex-1 border-t border-gray-200" />
                    </div>
                  )}

                  {/* Apply same to all checkbox */}
                  {showApplySame && (
                    <label className="flex items-center gap-2 mb-3 cursor-pointer text-sm text-gray-600 hover:text-gray-800">
                      <input
                        type="checkbox"
                        checked={applySameToAll[typeName] || false}
                        onChange={e => handleApplySameToAll(typeName, e.target.checked, groupProducts)}
                        className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                      />
                      Apply same measurements to all {typeName} products ({groupProducts.length})
                    </label>
                  )}

                  {/* Per-product cards */}
                  {groupProducts.map((product: any, index: number) => {
                    const key = uniqueKey(product);
                    const imageData = product.image || product.imageUrl || product.rawImage;
                    const imageUrl = imageData ? getImageUrl(imageData) : null;
                    const bookedFrom = product.booked_from || booking?.booked_from;
                    const bookedTo = product.booked_to || booking?.booked_to;
                    const hasTemplate = !!getTemplateFields(product);
                    const productMatchingProfiles = getMatchingProfiles(product);
                    const selectedProfileId = selectedProfilePerProduct[key] ?? null;

                    // Find measurement groups that can be copied from earlier products
                    const productFlatIndex = allProductsFlat.indexOf(product);
                    const productsBefore = allProductsFlat.slice(0, productFlatIndex);
                    const copyableGroups = productsBefore.length > 0 ? findCopyableGroupsFromAbove(product, productsBefore) : {};

                    return (
                      <div key={key} className="bg-gray-50 rounded-lg p-4 mb-4">
                        {/* Product info */}
                        <div className="flex gap-4 mb-4">
                          <div className="w-16 h-20 bg-gray-200 rounded overflow-hidden flex-shrink-0">
                            {imageUrl ? (
                              <img src={imageUrl} alt={product.name} className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <span className="text-2xl">👔</span>
                              </div>
                            )}
                          </div>
                          <div className="flex-1">
                            <div className="mb-1">
                              <h4 className="font-semibold text-gray-900">{product.name}</h4>
                              {product.code && (
                                <p className="text-xs text-gray-500 font-mono mt-0.5">Code: {product.code}{product.size ? ` · Size: ${product.size}` : ''}</p>
                              )}
                            </div>
                            <p className="text-sm text-gray-600 mt-1">
                              ₹{Math.floor(product.effective_rent || product.rent || 0)} / Day
                              {product.effective_rent && product.effective_rent < product.rent && (
                                <span className="text-xs text-gray-400 line-through ml-1">₹{Math.floor(product.rent)}</span>
                              )}
                            </p>
                            <p className="text-sm text-red-600 mt-1">
                              Dates: {new Date(bookedFrom).toLocaleDateString('en-GB')} To {new Date(bookedTo).toLocaleDateString('en-GB')}
                            </p>
                          </div>
                        </div>

                        {/* Past measurements dropdown (per product) */}
                        {productMatchingProfiles.length > 0 && hasTemplate && (
                          <ProfileDropdown
                            profiles={productMatchingProfiles}
                            selectedId={selectedProfileId}
                            onSelect={(profileId) => handleProfileSelect(key, product, profileId)}
                            typeName={typeName}
                          />
                        )}

                        {renderTemplateFields(
                          product,
                          key,
                          field => measurements[key]?.[field] || '',
                          (field, value) => handleMeasurementChangeWithSync(key, field, value, typeName, groupProducts),
                          false,
                          Object.keys(copyableGroups).length > 0 ? copyableGroups : undefined,
                        )}

                        <div className={hasTemplate ? 'mt-4' : ''}>
                          <label className="block text-sm font-medium text-gray-700 mb-2">
                            Special Requirements (if any):
                          </label>
                          <textarea
                            placeholder="Enter any additional fitting requirements"
                            value={specialRequirements[key] || ''}
                            onChange={e => {
                              onSpecialRequirementsChange({ ...specialRequirements, [key]: e.target.value });
                            }}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                            rows={2}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            <div className="flex gap-3 mt-6">
              <button
                onClick={onClose}
                className="flex-1 px-6 py-3 text-gray-700 bg-white border border-gray-300 rounded-lg font-medium hover:bg-gray-50"
              >
                CANCEL
              </button>
              <button
                onClick={handleConfirmSave}
                className="flex-1 px-6 py-3 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700"
              >
                SAVE
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: edit mode ─────────────────────────────────────────────────────

  if (!selectedProduct) return null;

  const key = uniqueKey(selectedProduct);

  const refundLocked = isProductRefunded ? isProductRefunded(selectedProduct.id) : false;
  const inputsDisabled = refundLocked;
  const hasTemplate = !!getTemplateFields(selectedProduct);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg p-6 max-w-2xl w-full mx-4 my-8 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold text-gray-900">Measurements</h2>
          <button onClick={onClose} className="text-gray-600 hover:text-gray-900">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Product Info */}
        <div className="bg-gray-50 rounded-lg p-4 mb-6">
          <div className="flex gap-4">
            <div className="w-20 h-28 bg-gray-200 rounded overflow-hidden flex-shrink-0">
              {getImageUrl(selectedProduct.image) ? (
                <img
                  src={getImageUrl(selectedProduct.image)!}
                  alt={selectedProduct.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <span className="text-2xl">👔</span>
                </div>
              )}
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-gray-900 mb-1">{selectedProduct.name}</h3>
              {selectedProduct.code && (
                <p className="text-xs text-gray-500 font-mono mb-1">Code: {selectedProduct.code}{selectedProduct.size ? ` · Size: ${selectedProduct.size}` : ''}</p>
              )}
              <p className="text-sm text-gray-600">₹{Math.floor(selectedProduct.rent || 0)} / Day</p>
            </div>
          </div>
        </div>

        {inputsDisabled && (
          <div className="bg-yellow-50 border-l-4 border-yellow-400 rounded-lg p-4 mb-6">
            <div className="flex items-center">
              <svg className="w-5 h-5 text-yellow-600 mr-2" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
              <p className="text-yellow-800 font-medium">
                Measurements cannot be changed after a refund has been completed.
              </p>
            </div>
          </div>
        )}

        {/* Past measurements dropdown for edit mode */}
        {!inputsDisabled && hasTemplate && (() => {
          const editMatchingProfiles = getMatchingProfiles(selectedProduct);
          if (editMatchingProfiles.length === 0) return null;
          const editSelectedProfileId = selectedProfilePerProduct[key] ?? null;
          return (
            <ProfileDropdown
              profiles={editMatchingProfiles}
              selectedId={editSelectedProfileId}
              onSelect={(profileId) => {
                setSelectedProfilePerProduct(prev => ({ ...prev, [key]: profileId }));
                if (profileId === null) {
                  setEditingMeasurements({});
                } else {
                  const selected = editMatchingProfiles.find(p => p.id === profileId);
                  if (selected) {
                    setEditingMeasurements({ ...selected.measurements });
                  }
                }
              }}
              typeName={selectedProduct.name}
            />
          );
        })()}

        {/* Measurement inputs */}
        <div className="space-y-6">
          {renderTemplateFields(
            selectedProduct,
            key,
            field => editingMeasurements[field] || '',
            (field, value) => handleEditMeasurementChange(field, value),
            inputsDisabled,
          )}
          <div className={hasTemplate ? 'mt-4' : ''}>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Special Requirements (if any):
            </label>
            <textarea
              placeholder="Enter any additional fitting requirements"
              value={editingSpecialRequirements}
              onChange={e => setEditingSpecialRequirements(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
              rows={3}
              disabled={inputsDisabled}
            />
          </div>
        </div>

        {/* Footer buttons */}
        <div className="mt-6 flex gap-3 justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2 text-gray-700 bg-white border border-gray-300 rounded-lg font-medium hover:bg-gray-50"
          >
            Cancel
          </button>
          {!inputsDisabled && (
            <button
              onClick={handleEditSave}
              className="px-6 py-2 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700"
            >
              Save
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
