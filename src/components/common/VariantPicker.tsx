import React from 'react';
import { isBatteryChargerCompatible } from '../../lib/modelAndLedger.ts';
import type { BatteryMaster, ChargerMaster, ColourOption, VehicleModel } from '../../types/erp.ts';

export interface VariantSelection {
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryId?: string;
  batteryCode?: string;
  batteryName?: string;
  chargerId?: string;
  chargerCode?: string;
  chargerName?: string;
  bomId?: string;
  bomVersion?: string;
  suggestedHsn?: string;
  suggestedGstRate?: number;
  suggestedSellingPrice?: number;
  suggestedPurchasePrice?: number;
}

interface VariantPickerProps {
  value: VariantSelection;
  models: VehicleModel[];
  colours: ColourOption[];
  batteries: BatteryMaster[];
  chargers: ChargerMaster[];
  onChange: (next: VariantSelection) => void;
}

export const VariantPicker: React.FC<VariantPickerProps> = ({
  value,
  models,
  colours,
  batteries,
  chargers,
  onChange,
}) => {
  const activeModels = models.filter((m) => m.status === 'active');
  if (activeModels.length === 0) return null;

  const selectedModel = activeModels.find((m) => m.id === value.vlModelId);

  const availColours = selectedModel?.config?.colourIds?.length
    ? colours.filter((c) => c.status === 'active' && selectedModel.config.colourIds.includes(c.id))
    : colours.filter((c) => c.status === 'active');

  const availBatteries = selectedModel?.config?.batteryIds?.length
    ? batteries.filter((b) => b.status === 'active' && selectedModel.config.batteryIds.includes(b.id))
    : batteries.filter((b) => b.status === 'active');

  const selectedBattery = batteries.find((b) => b.id === value.batteryId);

  const availChargers = chargers.filter((ch) => {
    if (ch.status !== 'active') return false;
    if (selectedModel?.config?.chargerIds?.length && !selectedModel.config.chargerIds.includes(ch.id)) {
      return false;
    }
    if (selectedBattery) {
      return isBatteryChargerCompatible(selectedBattery, ch);
    }
    return true;
  });

  const handleModel = (id: string) => {
    if (!id) {
      onChange({});
      return;
    }
    const m = activeModels.find((x) => x.id === id);
    if (!m) return;
    const defCol = colours.find((c) => c.id === m.config?.defaultColourId);
    const defBat = batteries.find((b) => b.id === m.config?.defaultBatteryId);
    const defCh = chargers.find((c) => c.id === m.config?.defaultChargerId);
    onChange({
      vlModelId: m.id,
      vlModelCode: m.modelCode,
      vlModelName: m.modelName,
      colourId: defCol?.id || '',
      colourCode: defCol?.colourCode || '',
      colourName: defCol?.colourName || '',
      batteryId: defBat?.id || '',
      batteryCode: defBat?.batteryCode || '',
      batteryName: defBat?.batteryName || '',
      chargerId: defCh?.id || '',
      chargerCode: defCh?.chargerCode || '',
      chargerName: defCh?.chargerName || '',
      bomId: m.config?.approvedBomId || '',
      bomVersion: m.config?.approvedBomVersion || '',
      suggestedHsn: m.config?.hsnCode || m.hsnCode,
      suggestedGstRate: m.config?.gstRate ?? m.gstRate,
      suggestedSellingPrice: m.standardSellingPrice,
      suggestedPurchasePrice: m.standardPurchasePrice,
    });
  };

  return (
    <div className="flex flex-wrap gap-1 mt-1">
      <select
        value={value.vlModelId || ''}
        onChange={(e) => handleModel(e.target.value)}
        className="px-1.5 py-0.5 text-[10px] rounded border border-[#DCC8CE] bg-[#FAF6F7] text-[#3B0818] max-w-[140px]"
        title="VL Model"
      >
        <option value="">VL Model (Optional)</option>
        {activeModels.map((m) => (
          <option key={m.id} value={m.id}>
            {m.modelCode} · {m.modelName}
          </option>
        ))}
      </select>

      {selectedModel && (
        <>
          <select
            value={value.colourId || ''}
            onChange={(e) => {
              const c = availColours.find((x) => x.id === e.target.value);
              onChange({
                ...value,
                colourId: c?.id || '',
                colourCode: c?.colourCode || '',
                colourName: c?.colourName || '',
              });
            }}
            className="px-1.5 py-0.5 text-[10px] rounded border border-[#DCC8CE] bg-white text-[#3B0818]"
            title="Colour"
          >
            <option value="">Colour</option>
            {availColours.map((c) => (
              <option key={c.id} value={c.id}>
                {c.colourName}
              </option>
            ))}
          </select>

          <select
            value={value.batteryId || ''}
            onChange={(e) => {
              const b = availBatteries.find((x) => x.id === e.target.value);
              onChange({
                ...value,
                batteryId: b?.id || '',
                batteryCode: b?.batteryCode || '',
                batteryName: b?.batteryName || '',
                chargerId: '',
                chargerCode: '',
                chargerName: '',
              });
            }}
            className="px-1.5 py-0.5 text-[10px] rounded border border-[#DCC8CE] bg-white text-[#3B0818] max-w-[130px]"
            title="Compatible Battery"
          >
            <option value="">Battery</option>
            {availBatteries.map((b) => (
              <option key={b.id} value={b.id}>
                {b.batteryCode} · {b.batteryName}
              </option>
            ))}
          </select>

          <select
            value={value.chargerId || ''}
            onChange={(e) => {
              const ch = availChargers.find((x) => x.id === e.target.value);
              onChange({
                ...value,
                chargerId: ch?.id || '',
                chargerCode: ch?.chargerCode || '',
                chargerName: ch?.chargerName || '',
              });
            }}
            className="px-1.5 py-0.5 text-[10px] rounded border border-[#DCC8CE] bg-white text-[#3B0818] max-w-[130px]"
            title="Compatible Charger"
          >
            <option value="">Charger</option>
            {availChargers.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.chargerCode} · {ch.chargerName}
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
};
