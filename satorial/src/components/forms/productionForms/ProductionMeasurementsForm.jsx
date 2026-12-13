import { useState, useEffect, useMemo } from "react";
import PropTypes from "prop-types";
import { Ruler, ChevronLeft, ChevronRight } from "lucide-react";
import { getMeasurementsForGender, getUnitLabel, MeasurementPlaceholder, MEASUREMENT_UNIT_OPTIONS } from "../../../utils/measurementConfig";
import { GENDER_TARGETS, SIZE_CATEGORIES } from "../../../constants/productionConstants";

/**
 * Step 2 of the production wizard.
 *
 * Single-size orders keep the original flat measurement set (and require an
 * e-commerce size). Multi-size orders (order.size_lines with more than one
 * size) capture one measurement set per size and submit them as
 * `size_measurements: { <size>: { <field>: value } }`.
 */
const ProductionMeasurementsForm = ({
  initialGender = "Unisex",
  initialSize = "",
  initialUnit = "cm",
  initialMeasurements = {},
  initialSizeMeasurements = {},
  sizeLines = [],
  onBack,
  onNext,
  loading,
}) => {
  const sizes = useMemo(
    () => (Array.isArray(sizeLines) ? sizeLines.map((line) => line.size).filter(Boolean) : []),
    [sizeLines]
  );
  const multiSize = sizes.length > 1;

  const [gender, setGender] = useState(initialGender);
  const [sizeCategory, setSizeCategory] = useState(initialSize || (sizes.length === 1 ? sizes[0] : ""));
  const [unit, setUnit] = useState(initialUnit);
  const [activeSize, setActiveSize] = useState(sizes[0] || "");
  const [measurements, setMeasurements] = useState({});
  const [measurementsBySize, setMeasurementsBySize] = useState({});
  const [errors, setErrors] = useState({});

  const showMeasurements = gender !== "Unisex";
  const fields = showMeasurements ? getMeasurementsForGender(gender) : [];
  const sizesKey = sizes.join("|");

  useEffect(() => {
    if (!multiSize) {
      const init = {};
      fields.forEach((f) => {
        init[f.key] = initialMeasurements[f.key] ?? "";
      });
      setMeasurements(init);
      return;
    }
    const init = {};
    sizes.forEach((size) => {
      const existing = initialSizeMeasurements[size] || {};
      init[size] = {};
      fields.forEach((f) => {
        init[size][f.key] = existing[f.key] ?? "";
      });
    });
    setMeasurementsBySize(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gender, sizesKey]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (multiSize) {
      setMeasurementsBySize((prev) => ({
        ...prev,
        [activeSize]: { ...(prev[activeSize] || {}), [name]: value },
      }));
      setErrors((prev) => {
        const key = `${activeSize}.${name}`;
        return prev[key] ? { ...prev, [key]: "" } : prev;
      });
      return;
    }
    setMeasurements((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: "" }));
  };

  const isInvalidNumber = (value) => {
    if (value === "" || value == null) return false;
    return isNaN(value) || Number(value) <= 0;
  };

  const validate = () => {
    const newErrors = {};
    let ok = true;
    if (!multiSize && !sizeCategory) {
      newErrors.size_category = "Size category is required for e-commerce listing.";
      ok = false;
    }
    if (multiSize) {
      sizes.forEach((size) => {
        fields.forEach(({ key }) => {
          if (isInvalidNumber((measurementsBySize[size] || {})[key])) {
            newErrors[`${size}.${key}`] = "Enter a valid number";
            ok = false;
          }
        });
      });
    } else {
      fields.forEach(({ key }) => {
        if (isInvalidNumber(measurements[key])) {
          newErrors[key] = "Enter a valid number";
          ok = false;
        }
      });
    }
    setErrors(newErrors);
    return ok;
  };

  const handleNext = () => {
    if (!validate()) return;
    if (multiSize) {
      onNext({
        gender_target: gender,
        measurement_unit: unit,
        size_measurements: measurementsBySize,
      });
      return;
    }
    onNext({
      gender_target: gender,
      size_category: sizeCategory,
      measurement_unit: unit,
      measurements,
    });
  };

  const activeValues = multiSize ? measurementsBySize[activeSize] || {} : measurements;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <Ruler size={20} className="text-blue-600" />
          Measurements & Size (Step 2)
        </h3>
        <p className="text-sm text-gray-500 mt-1">
          {multiSize
            ? "Capture measurements for each size in this production run."
            : "Define the target gender and e-commerce size, then capture per-unit measurements. Lifted from client measurement flow — icons and units preserved."}
        </p>
      </div>

      <div className={`grid grid-cols-1 ${multiSize ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-4`}>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Gender Target *</label>
          <select value={gender} onChange={(e) => setGender(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500">
            {GENDER_TARGETS.map((g) => (
              <option key={g.value} value={g.value}>{g.label}</option>
            ))}
          </select>
        </div>
        {!multiSize && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Size Category *</label>
            <select value={sizeCategory} onChange={(e) => setSizeCategory(e.target.value)} className={`w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 ${errors.size_category ? "border-red-500" : "border-gray-300"}`}>
              <option value="">Select size (e-commerce)</option>
              {SIZE_CATEGORIES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            {errors.size_category && <p className="text-red-500 text-xs mt-1">{errors.size_category}</p>}
            <p className="text-xs text-gray-400 mt-1">For listings: S/M/L etc. Tailors use measurements.</p>
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Unit</label>
          <select value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500">
            {MEASUREMENT_UNIT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      {multiSize && (
        <div className="flex flex-wrap gap-2">
          {sizes.map((size) => {
            const qty = sizeLines.find((line) => line.size === size)?.quantity;
            const active = size === activeSize;
            return (
              <button
                key={size}
                type="button"
                onClick={() => setActiveSize(size)}
                className={`px-3 py-1.5 rounded-lg border text-sm font-medium ${active ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}`}
              >
                {size}
                {qty ? <span className={`ml-1 text-xs ${active ? "text-blue-100" : "text-gray-400"}`}>×{qty}</span> : null}
              </button>
            );
          })}
        </div>
      )}

      {showMeasurements ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
          {fields.map(({ key, label, icon }) => {
            const errorKey = multiSize ? `${activeSize}.${key}` : key;
            return (
              <div key={key} className="flex items-center gap-3">
                <div className="w-20 h-20 flex-shrink-0">
                  <MeasurementPlaceholder label={label} icon={icon} />
                </div>
                <div className="flex-1">
                  <label className="text-gray-600 text-sm font-medium block mb-1">
                    {label}
                    {multiSize && <span className="text-gray-400 font-normal"> · {activeSize}</span>}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      name={key}
                      value={activeValues[key] || ""}
                      onChange={handleChange}
                      placeholder="0.00"
                      className={`border ${errors[errorKey] ? "border-red-500" : "border-gray-300"} rounded-lg px-3 py-2 pr-10 w-full text-sm focus:outline-none focus:ring-2 ${errors[errorKey] ? "focus:ring-red-200" : "focus:ring-blue-200"}`}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm font-medium">{getUnitLabel(unit)}</span>
                  </div>
                  {errors[errorKey] && <p className="text-red-500 text-xs mt-1">{errors[errorKey]}</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 flex items-start gap-3">
          <Ruler size={18} className="text-gray-400 mt-0.5 flex-shrink-0" />
          <p className="text-sm text-gray-500">
            Measurements are optional for <span className="font-semibold text-gray-700">Unisex</span> items (e.g. caps, custom handbags). You can continue without entering any measurements.
          </p>
        </div>
      )}

      <div className="flex justify-between pt-4 border-t border-gray-100">
        <button onClick={onBack} className="border border-gray-300 text-gray-600 px-5 py-2.5 rounded-lg hover:bg-gray-50 text-sm font-medium flex items-center gap-1">
          <ChevronLeft size={16} /> Back
        </button>
        <button onClick={handleNext} disabled={loading} className="bg-blue-600 text-white px-6 py-2.5 rounded-lg hover:bg-blue-700 disabled:bg-blue-400 text-sm font-medium flex items-center gap-1">
          Save Measurements & Continue <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
};

ProductionMeasurementsForm.propTypes = {
  initialGender: PropTypes.string,
  initialSize: PropTypes.string,
  initialUnit: PropTypes.string,
  initialMeasurements: PropTypes.object,
  initialSizeMeasurements: PropTypes.object,
  sizeLines: PropTypes.array,
  onBack: PropTypes.func.isRequired,
  onNext: PropTypes.func.isRequired,
  loading: PropTypes.bool,
};

export default ProductionMeasurementsForm;
