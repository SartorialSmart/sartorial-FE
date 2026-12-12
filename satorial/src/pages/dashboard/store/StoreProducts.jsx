import { useEffect, useState } from "react";
import { Card, Table, Button, Tag, Space, message, Modal, Alert, Typography, Spin } from "antd";
import { ShopOutlined } from "@ant-design/icons";
import EcommerceService from "../../../services/EcommerceService";
import ProductEditor from "../../../components/ecommerce/ProductEditor";
import EcommerceSideBarLayout from "../../../components/navs/EcommerceSideBarLayout";
import { legacyStoreUrl } from "../../../utils/storefrontUrls";

const { Text } = Typography;

const unwrapStores = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.results)) return raw.results;
  if (Array.isArray(raw.data)) return raw.data;
  if (Array.isArray(raw.stores)) return raw.stores;
  if (raw.store_name && raw.store_slug) return [raw];
  return [];
};

const StoreProducts = () => {
  const [store, setStore] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [queue, setQueue] = useState(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [pulling, setPulling] = useState(false);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const raw = await EcommerceService.listStores();
      const list = unwrapStores(raw);
      const first = list[0] || null;
      setStore(first);
      if (first) {
        const prodsRaw = await EcommerceService.listProducts({ store: first.id }).catch((e) => {
          console.error("[StoreProducts] listProducts failed:", e.response?.data || e);
          throw e;
        });
        const prods = Array.isArray(prodsRaw) ? prodsRaw : prodsRaw?.results || prodsRaw?.data || [];
        setProducts(prods);
      } else {
        setProducts([]);
      }
    } catch (e) {
      const status = e.response?.status;
      const rawData = e.response?.data;
      const msg =
        rawData?.detail ||
        rawData?.error ||
        rawData?.message ||
        (typeof rawData === "string" ? rawData : null) ||
        e.message ||
        "Failed to load store";
      setLoadError({ status, message: msg, raw: rawData, url: e.config?.url });
      console.error("[StoreProducts] listStores failed:", { status, rawData, error: e });
      setStore(null);
      setProducts([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const refreshProducts = async () => {
    if (!store) return;
    try {
      const prodsRaw = await EcommerceService.listProducts({ store: store.id });
      const prods = Array.isArray(prodsRaw) ? prodsRaw : prodsRaw?.results || prodsRaw?.data || [];
      setProducts(prods);
    } catch (e) {
      console.error("[StoreProducts] refresh failed:", e.response?.data || e);
      message.error("Failed to refresh products");
    }
  };

  const openSync = async () => {
    setSyncOpen(true);
    setQueue(null);
    setQueueLoading(true);
    try {
      const data = await EcommerceService.readyToList();
      setQueue(data);
    } catch (e) {
      console.error("[StoreProducts] ready-to-list failed:", e.response?.data || e);
      message.error(e.response?.data?.error || "Failed to load the ready-to-list queue");
      setSyncOpen(false);
    } finally {
      setQueueLoading(false);
    }
  };

  const pullIntoStorefront = async () => {
    setPulling(true);
    try {
      const res = await EcommerceService.pullInventoryToStorefront({ store: store.id });
      message.success(
        `Pulled ${res.created_variants} variant(s) into ${res.created_products} new draft product(s)`,
      );
      setSyncOpen(false);
      await refreshProducts();
    } catch (e) {
      console.error("[StoreProducts] inventory pull failed:", e.response?.data || e);
      message.error(e.response?.data?.error || "Failed to pull inventory into the storefront");
    } finally {
      setPulling(false);
    }
  };

  if (loading) {
    return (
      <EcommerceSideBarLayout>
        <div className="flex justify-center py-16">
          <Spin tip="Loading your store..." />
        </div>
      </EcommerceSideBarLayout>
    );
  }

  // No store — 1 per org empty state
  if (!store) {
    return (
      <EcommerceSideBarLayout>
        <div className="space-y-6 max-w-3xl">
          {loadError && (
            <Alert
              type="error"
              showIcon
              message={`Couldn’t load your store${loadError.status ? ` (HTTP ${loadError.status})` : ""}`}
              description={
                <div className="space-y-2">
                  <div>{loadError.message}</div>
                  <div className="text-xs text-gray-500">
                    Request: <Text code>{loadError.url || "GET /ecommerce/stores/"}</Text> · VITE_BASE_URL:{" "}
                    <Text code>{import.meta.env.VITE_BASE_URL || "(not set)"}</Text>
                  </div>
                  {loadError.raw && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-gray-600">Show server response</summary>
                      <pre className="mt-2 p-2 bg-gray-50 rounded overflow-auto max-h-40">
                        {typeof loadError.raw === "string" ? loadError.raw : JSON.stringify(loadError.raw, null, 2)}
                      </pre>
                    </details>
                  )}
                  <Button size="small" onClick={load} className="mt-2">
                    Retry
                  </Button>
                  <div className="text-xs text-gray-500">
                    Check DevTools → Network → GET /ecommerce/stores/ and Console for [StoreProducts] log. Ensure you’re
                    logged in as the same Organization that created the store.
                  </div>
                </div>
              }
            />
          )}
          <Card title="Store products">
            <div className="text-center py-6">
              <ShopOutlined className="text-4xl text-gray-300 mb-3" />
              <p className="text-gray-600 mb-2">You don’t have a storefront yet.</p>
              <p className="text-sm text-gray-500 mb-4">Create it first, then add products to it.</p>
              <Button type="primary" href="/store/settings">
                Create your store
              </Button>
            </div>
          </Card>
        </div>
      </EcommerceSideBarLayout>
    );
  }

  // Store exists — single-store mode: no dropdown needed (desu ne)
  return (
    <EcommerceSideBarLayout>
      <div className="space-y-6">
        <div className="flex items-center gap-2">
          <ShopOutlined />
          <Text type="secondary">
            Adding products to <Text strong>{store.store_name}</Text>{" "}
            <Text code className="font-mono">
              {legacyStoreUrl(store)}
            </Text>{" "}
            · {store.currency}
          </Text>
          <Tag color={store.is_active ? "green" : "red"}>{store.is_active ? "Active" : "Inactive"}</Tag>
        </div>

        <Card
          title={`Products — ${store.store_name}`}
          extra={
            <Space>
              <Button onClick={openSync}>Sync From ERP</Button>
              <Button
                type="primary"
                onClick={() => {
                  setEditing(null);
                  setOpen(true);
                }}
              >
                Add product to {store.store_name}
              </Button>
            </Space>
          }
        >
          <Table
            rowKey="id"
            dataSource={products}
            columns={[
              { title: "Title", dataIndex: "title" },
              { title: "Slug", dataIndex: "slug" },
              { title: "Status", dataIndex: "status", render: (v) => <Tag color={v === "published" ? "green" : "orange"}>{v}</Tag> },
              { title: "Featured", dataIndex: "is_featured", render: (v) => (v ? "Yes" : "No") },
              { title: "Stock", dataIndex: "current_stock" },
              {
                title: "Actions",
                render: (_, rec) => (
                  <Space>
                    {rec.status !== "published" && (
                      <Button
                        type="primary"
                        ghost
                        onClick={async () => {
                          try {
                            await EcommerceService.updateProduct(rec.id, { status: "published" });
                            message.success("Published - it is now live on your storefront");
                            refreshProducts();
                          } catch (e) {
                            message.error(
                              e.response?.data?.error || e.response?.data?.detail || "Failed to publish product",
                            );
                          }
                        }}
                      >
                        Publish
                      </Button>
                    )}
                    <Button
                      onClick={() => {
                        setEditing(rec);
                        setOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      danger
                      onClick={async () => {
                        await EcommerceService.deleteProduct(rec.id);
                        message.success("Deleted");
                        refreshProducts();
                      }}
                    >
                      Delete
                    </Button>
                  </Space>
                ),
              },
            ]}
            locale={{
              emptyText: `No products yet in ${store.store_name}. Click “Add product” to create your first one.`,
            }}
          />
        </Card>
        <Modal open={open} onCancel={() => setOpen(false)} footer={null} width={700} destroyOnClose>
          <ProductEditor
            storeId={store.id}
            product={editing}
            onSaved={async () => {
              setOpen(false);
              await refreshProducts();
            }}
          />
        </Modal>
        <Modal
          open={syncOpen}
          onCancel={() => setSyncOpen(false)}
          title="Ready to list from ERP"
          okText={queue?.total_items ? `Pull ${queue.total_units} unit(s) into drafts` : "Nothing to pull"}
          okButtonProps={{ disabled: !queue?.total_items, loading: pulling }}
          onOk={pullIntoStorefront}
          width={640}
        >
          {queueLoading ? (
            <div className="flex justify-center py-8">
              <Spin />
            </div>
          ) : !queue?.items?.length ? (
            <Alert
              type="info"
              showIcon
              message="No completed production inventory waiting to be listed."
              description="Orders marked Ready To List in Production Orders appear here once their finished goods are in inventory and not yet linked to a storefront product."
            />
          ) : (
            <div className="space-y-3">
              <Text type="secondary">
                {queue.total_items} item(s) · {queue.total_units} unit(s) ready to pull
              </Text>
              {queue.items.map((item) => (
                <div key={`${item.item_name}-${item.category || ""}`} className="border rounded p-3">
                  <div className="flex items-center justify-between">
                    <Text strong>{item.item_name}</Text>
                    {item.category && <Tag>{item.category}</Tag>}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.sizes.map((size) => (
                      <Tag key={size.inventory_id} color="blue">
                        {size.size} · {size.quantity} pcs
                        {size.selling_price ? ` · ${size.selling_price} ${store.currency || ""}` : ""}
                      </Tag>
                    ))}
                  </div>
                </div>
              ))}
              <Text type="secondary" className="text-xs">
                Products are created as drafts so you can review price, images and description before publishing.
              </Text>
            </div>
          )}
        </Modal>
      </div>
    </EcommerceSideBarLayout>
  );
};

export default StoreProducts;
