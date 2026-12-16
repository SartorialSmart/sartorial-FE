import { useState, useEffect, useRef } from "react";
import { Factory, Upload, X } from "lucide-react";
import PropTypes from "prop-types";
import { useAuth } from "../../../contexts/AuthContext";
import ProductionService from "../../../services/ProductionService";
import InventoryService from "../../../services/InventoryService";
import LocationService from "../../../services/LocationService";
import SuccessModal from "../../modals/SuccessModal";
import { extractErrorMessage } from "../../../../utils/errorUtils";
import { isAdminRole } from "../../../utils/permissions";
import ImageEditorModal from "../../modals/ImageEditorModal";
import { PRODUCTION_PRIORITIES, SIZE_CATEGORIES } from "../../../constants/productionConstants";

const getTodayDateString = () => {
  const today = new Date();
  const timezoneOffset = today.getTimezoneOffset() * 60000;
  return new Date(today.getTime() - timezoneOffset).toISOString().split("T")[0];
};

const AddProductionOrderForm = ({ onClose, onCreated, onCreatedFallback }) => {
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState([]);
  const [locations, setLocations] = useState([]);
  const [existingOrders, setExistingOrders] = useState([]);
  const [copiedOrderId, setCopiedOrderId] = useState("");
  const [isErrorModalOpen, setIsErrorModalOpen] = useState(false);
  const [errorTitle, setErrorTitle] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const { user } = useAuth();
  const isAdmin = isAdminRole(user?.role);
  const todayDate = getTodayDateString();

  const [formData, setFormData] = useState({
    created_by: user.id,
    title: "",
    description: "",
    category: "",
    priority: "medium",
    total_quantity: "",
    location: isAdmin ? "" : user?.location || "",
    order_created_at: todayDate,
    target_completion_date: todayDate,
    image_url: "",
  });
  const [errors, setErrors] = useState({});
  const [sizeQuantities, setSizeQuantities] = useState({});
  const [uploadingImage, setUploadingImage] = useState(false);
  const [pendingImage, setPendingImage] = useState(null);
  const fileInputRef = useRef(null);

  const selectedSizes = SIZE_CATEGORIES.filter((s) => s.value in sizeQuantities);
  const totalQuantity = Object.values(sizeQuantities).reduce(
    (sum, q) => sum + (Number(q) || 0),
    0
  );

  const toggleSize = (value) => {
    setSizeQuantities((prev) => {
      const next = { ...prev };
      if (value in next) delete next[value];
      else next[value] = 1;
      return next;
    });
    setErrors((prev) => (prev.size_lines ? { ...prev, size_lines: undefined } : prev));
  };

  const setSizeQty = (value, qty) => {
    setSizeQuantities((prev) => ({ ...prev, [value]: qty }));
  };

  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorTitle("Error");
      setErrorMessage("Please choose an image file.");
      setIsErrorModalOpen(true);
      return;
    }
    setPendingImage(file);
  };

  const handleImageApply = async (editedFile) => {
    setPendingImage(null);
    if (editedFile.size > 5 * 1024 * 1024) {
      setErrorTitle("Error");
      setErrorMessage("Image must be 5MB or smaller.");
      setIsErrorModalOpen(true);
      return;
    }
    setUploadingImage(true);
    try {
      const data = new FormData();
      data.append("image", editedFile);
      const uploaded = await ProductionService.uploadImage(data);
      setFormData((prev) => ({ ...prev, image_url: uploaded.url || "" }));
    } catch (err) {
      setErrorTitle("Error");
      setErrorMessage(extractErrorMessage(err, "Image upload failed. Please try again."));
      setIsErrorModalOpen(true);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev));
  };

  const validateForm = () => {
    const newErrors = {};
    const { title, category, location } = formData;
    if (!title.trim()) newErrors.title = "Production title is required.";
    if (!category) newErrors.category = "Please select a production category.";
    if (selectedSizes.length === 0) {
      newErrors.size_lines = "Select at least one size.";
    } else if (selectedSizes.some((s) => !(Number(sizeQuantities[s.value]) > 0))) {
      newErrors.size_lines = "Each selected size needs a quantity greater than 0.";
    }
    if (isAdmin && !location) newErrors.location = "Please select a location.";
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      setErrorTitle("Validation Error");
      setErrorMessage("Please fix the highlighted required fields.");
      return false;
    }
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) {
      setIsErrorModalOpen(true);
      return;
    }

    setLoading(true);
    try {
      const sizeLines = selectedSizes.map((s) => ({
        size: s.value,
        quantity: Number(sizeQuantities[s.value]),
      }));
      const created = await ProductionService.createOrder({
        ...formData,
        category: selectedCategory,
        size_lines: sizeLines,
        total_quantity: sizeLines.reduce((sum, line) => sum + line.quantity, 0),
      });
      setFormData({
        created_by: user.id,
        title: "",
        description: "",
        category: "",
        priority: "medium",
        total_quantity: "",
        location: isAdmin ? "" : user?.location || "",
        order_created_at: getTodayDateString(),
        target_completion_date: getTodayDateString(),
        image_url: "",
      });
      setSelectedCategory(null);
      setSizeQuantities({});
      setCopiedOrderId("");
      // Wizard: prefer onCreated with payload; fallback fetch
      if (onCreated && created) onCreated(created);
      else if (onCreatedFallback) await onCreatedFallback();
      else if (onClose) onClose();
    } catch (error) {
      setErrorTitle("Error");
      setErrorMessage(
        extractErrorMessage(error, "Failed to create production order. Please try again.")
      );
      setIsErrorModalOpen(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const response = await InventoryService.listInventoryCategory();
        setCategories(Array.isArray(response) ? response : response?.results || []);
      } catch {
        setErrorTitle("Error");
        setErrorMessage("Failed to fetch inventory categories.");
        setIsErrorModalOpen(true);
      }
    };

    const fetchLocations = async () => {
      try {
        const response = await LocationService.listLocations();
        const list = Array.isArray(response) ? response : response?.results || [];
        setLocations(list);
      } catch {
        // Location fetch failure shouldn't block the form.
      }
    };

    const fetchExistingOrders = async () => {
      try {
        const response = await ProductionService.listOrders();
        setExistingOrders(Array.isArray(response) ? response : response?.results || []);
      } catch {
        // Copy-from-existing is optional; ignore failures.
      }
    };

    fetchCategories();
    fetchLocations();
    fetchExistingOrders();
  }, []);

  const handleCopyOrder = (e) => {
    const orderId = e.target.value;
    setCopiedOrderId(orderId);
    if (!orderId) return;

    const order = existingOrders.find((o) => String(o.id) === String(orderId));
    if (!order) return;

    setErrors({});
    setSelectedCategory(order.category || null);
    const lines =
      Array.isArray(order.size_lines) && order.size_lines.length
        ? order.size_lines
        : order.size_category
        ? [{ size: order.size_category, quantity: Number(order.total_quantity) || 1 }]
        : [];
    setSizeQuantities(Object.fromEntries(lines.map((l) => [l.size, l.quantity])));
    setFormData((prev) => ({
      ...prev,
      title: order.title || "",
      description: order.description || "",
      category: order.category || "",
      priority: order.priority || "medium",
      location: isAdmin ? order.location || prev.location : prev.location,
      total_quantity: order.total_quantity || "",
      order_created_at: getTodayDateString(),
      target_completion_date: getTodayDateString(),
    }));
  };

  return (
    <div className="bg-gray-100 flex items-center justify-center rounded-lg">
      <div className="bg-white w-full rounded-lg p-8">
        <h2 className="text-2xl font-semibold mb-6 flex items-center gap-2">
          <Factory className="w-6 h-6 text-blue-600" />
          Create Production Order
        </h2>
        <form onSubmit={handleSubmit}>
          <div className="mb-6 pb-5 border-b border-gray-100">
            <label className="block text-gray-700 font-medium mb-2">
              Copy from an existing order{" "}
              <span className="text-xs text-gray-400 font-normal">(optional)</span>
            </label>
            <select
              name="copiedOrder"
              value={copiedOrderId}
              onChange={handleCopyOrder}
              disabled={loading}
              className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 bg-white"
            >
              <option value="">
                {existingOrders.length === 0
                  ? "No previous orders to copy from"
                  : "Select a previous order to renew (e.g. when stock is exhausted)"}
              </option>
              {existingOrders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.title} — {order.status} ({Number(order.total_quantity) || 0} units)
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-400 mt-1.5">
              Picking an order pre-fills this form with its configuration. Adjust the
              quantity and dates, then save to create a new production run.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-700 font-medium mb-2">
                Location *
              </label>
              {isAdmin ? (
                <select
                  name="location"
                  value={formData.location}
                  onChange={handleChange}
                  className={`w-full border rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 ${
                    errors.location ? "border-red-500" : "border-gray-300"
                  }`}
                  disabled={loading}
                >
                  <option value="">Select Location</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={
                    locations.find((loc) => String(loc.id) === String(user?.location))?.name ||
                    user?.location ||
                    "Your location"
                  }
                  readOnly
                  className="w-full border border-gray-300 rounded-md p-3 bg-gray-50 focus:ring-blue-500 focus:border-blue-500"
                />
              )}
              {errors.location && <p className="text-red-500 text-sm mt-1">{errors.location}</p>}
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-2">
                Priority
              </label>
              <select
                name="priority"
                value={formData.priority}
                onChange={handleChange}
                className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500"
                disabled={loading}
              >
                {PRODUCTION_PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4">
            <label className="block text-gray-700 font-medium mb-2">
              Production Title *
            </label>
            <input
              type="text"
              name="title"
              placeholder="e.g. Ready-made Lace Gowns Batch A"
              value={formData.title}
              onChange={handleChange}
              className={`w-full border rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 ${
                errors.title ? "border-red-500" : "border-gray-300"
              }`}
              disabled={loading}
            />
            {errors.title && <p className="text-red-500 text-sm mt-1">{errors.title}</p>}
          </div>

          <div className="mt-4">
            <label className="block text-gray-700 font-medium mb-2">
              Production Category *
            </label>
            <div className="flex flex-wrap gap-3">
              {categories && categories.length > 0 ? (
                categories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(category.id);
                      setFormData((prev) => ({ ...prev, category: category.id }));
                      setErrors((prev) => (prev.category ? { ...prev, category: undefined } : prev));
                    }}
                    className={`px-4 py-2 border rounded-md text-sm font-medium ${
                      selectedCategory === category.id
                        ? "bg-blue-600 text-white"
                        : errors.category
                        ? "border-red-400 text-gray-600"
                        : "border-gray-300 text-gray-600"
                    }`}
                    disabled={loading}
                  >
                    {category.name}
                  </button>
                ))
              ) : (
                <p className="text-gray-500">No categories available.</p>
              )}
            </div>
            {errors.category && <p className="text-red-500 text-sm mt-1">{errors.category}</p>}
          </div>

          <div className="mt-4">
            <label className="block text-gray-700 font-medium mb-2">
              Description
            </label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500"
              rows="3"
              placeholder="Describe the production run, fabric, sizing etc."
              disabled={loading}
            />
          </div>

          <div className="mt-4">
            <label className="block text-gray-700 font-medium mb-2">
              Sizes & Quantities *
            </label>
            <div className="flex flex-wrap gap-2">
              {SIZE_CATEGORIES.map((s) => {
                const active = s.value in sizeQuantities;
                return (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => toggleSize(s.value)}
                    disabled={loading}
                    className={`px-3 py-1.5 border rounded-md text-sm font-medium transition-colors ${
                      active
                        ? "bg-blue-600 text-white border-blue-600"
                        : "border-gray-300 text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
            {errors.size_lines && <p className="text-red-500 text-sm mt-1">{errors.size_lines}</p>}
            {selectedSizes.length > 0 && (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {selectedSizes.map((s) => (
                  <div key={s.value}>
                    <label className="block text-xs font-medium text-gray-500 mb-1">
                      {s.label} quantity
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={sizeQuantities[s.value]}
                      onChange={(e) => setSizeQty(s.value, e.target.value)}
                      disabled={loading}
                      className="w-full border border-gray-300 rounded-md p-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            )}
            <p className="text-sm text-gray-500 mt-2">
              Total: <span className="font-semibold text-gray-900">{totalQuantity}</span> units
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div>
              <label className="block text-gray-700 font-medium mb-2">
                Order Created *
              </label>
              <input
                type="date"
                name="order_created_at"
                value={formData.order_created_at}
                onChange={handleChange}
                className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500"
                disabled={loading}
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-2">
                Target Completion *
              </label>
              <input
                type="date"
                name="target_completion_date"
                value={formData.target_completion_date}
                onChange={handleChange}
                className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500"
                disabled={loading}
              />
            </div>
          </div>

          {/* Finished product image — uploaded to Cloudinary, wired to inventory → storefront */}
          <div className="mt-4">
            <label className="block text-gray-700 font-medium mb-2">
              Finished product image <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageSelect}
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading || uploadingImage}
                className="flex items-center gap-2 border border-gray-300 px-4 py-2.5 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                <Upload size={16} />
                {uploadingImage
                  ? "Uploading..."
                  : formData.image_url
                  ? "Replace image"
                  : "Upload image"}
              </button>
              {formData.image_url && (
                <>
                  <img
                    src={formData.image_url}
                    alt="Preview"
                    className="w-16 h-16 object-cover rounded-lg border border-gray-200"
                    onError={(e) => {
                      e.target.style.display = "none";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setFormData((prev) => ({ ...prev, image_url: "" }))}
                    className="p-1.5 text-gray-400 hover:text-red-600"
                    title="Remove image"
                  >
                    <X size={16} />
                  </button>
                </>
              )}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Uploaded to Cloudinary. It becomes the inventory photo and the default storefront image
              when the order completes.
            </p>
          </div>

          <div className="mt-6 text-right">
            <button
              type="submit"
              disabled={loading}
              className="bg-blue-600 text-white px-6 py-3 rounded-md font-medium hover:bg-blue-700 transition duration-300 disabled:opacity-50"
            >
              {loading ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      </div>

      {isErrorModalOpen && (
        <SuccessModal
          title={errorTitle}
          message={errorMessage}
          onClose={() => setIsErrorModalOpen(false)}
          isError={true}
        />
      )}

      <ImageEditorModal
        file={pendingImage}
        open={!!pendingImage}
        title="Edit product image"
        initialMaxDimension={1600}
        onCancel={() => setPendingImage(null)}
        onApply={handleImageApply}
      />
    </div>
  );
};

AddProductionOrderForm.propTypes = {
  onClose: PropTypes.func,
  onCreated: PropTypes.func,
  onCreatedFallback: PropTypes.func,
};

export default AddProductionOrderForm;
