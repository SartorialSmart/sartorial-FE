import { useEffect, useState } from "react";
import { Alert, Card, Form, Input, Select, Switch, Button, Table, Tag, Typography, message, Modal, Space, Popconfirm } from "antd";
import { Link } from "react-router-dom";
import EcommerceService from "../../../services/EcommerceService";
import EcommerceSideBarLayout from "../../../components/navs/EcommerceSideBarLayout";
import { useAuth } from "../../../contexts/AuthContext";

const PLATFORM_OPTIONS = [
  { value: "shopify", label: "Shopify" },
  { value: "woocommerce", label: "WooCommerce" },
  { value: "marketplace", label: "Sartorial Marketplace" },
];

const StoreIntegrations = () => {
  const [stores, setStores] = useState([]);
  const [configs, setConfigs] = useState([]);
  const [errors, setErrors] = useState([]);
  const [form] = Form.useForm();
  const [editForm] = Form.useForm();
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [syncingId, setSyncingId] = useState(null);
  const platform = Form.useWatch("platform", form) || "shopify";
  const isMarketplace = platform === "marketplace";
  const { user } = useAuth();
  const erpUserId = user?.id || "";

  const load = async () => {
    const st = await EcommerceService.listStores().catch(() => []);
    setStores(Array.isArray(st) ? st : st.results || []);
    const cfg = await EcommerceService.listExternalConfigs().catch(() => []);
    setConfigs(Array.isArray(cfg) ? cfg : cfg.results || []);
    const err = await EcommerceService.listSyncErrors().catch(() => []);
    setErrors(Array.isArray(err) ? err : err.results || []);
  };
  useEffect(() => { load(); }, []);

  const useErpUserId = () => {
    if (!erpUserId) return;
    form.setFieldsValue({
      settings: { ...(form.getFieldValue("settings") || {}), erp_business_id: erpUserId },
    });
  };

  const handleCreate = async (values) => {
    try {
      const payload = { ...values, store_url: values.store_url?.trim() || "" };
      if (payload.platform === "marketplace") {
        delete payload.api_key;
        delete payload.api_secret;
        payload.settings = {
          tenant_slug: values.settings?.tenant_slug?.trim() || "",
          erp_business_id: values.settings?.erp_business_id?.trim() || "",
        };
      }
      await EcommerceService.createExternalConfig(payload);
      message.success("Integration saved");
      form.resetFields();
      load();
    } catch (e) {
      const data = e.response?.data;
      const first = data && typeof data === "object" ? Object.values(data).flat()[0] : null;
      message.error(first || data?.error || "Failed to save integration");
    }
  };

  const openEdit = (config) => {
    setEditing(config);
    editForm.setFieldsValue({
      store_url: config.store_url,
      access_token: "",
      webhook_secret: "",
      is_enabled: config.is_enabled,
      sync_enabled: config.sync_enabled,
      tenant_slug: config.settings?.tenant_slug || "",
      erp_business_id: config.settings?.erp_business_id || "",
    });
  };

  const handleUpdate = async (values) => {
    if (!editing) return;
    setSaving(true);
    try {
      const payload = {
        store_url: values.store_url?.trim() || "",
        is_enabled: values.is_enabled,
        sync_enabled: values.sync_enabled,
      };
      // Blank secrets mean "keep the stored value" — never send an empty string.
      if (values.access_token) payload.access_token = values.access_token.trim();
      if (values.webhook_secret) payload.webhook_secret = values.webhook_secret.trim();
      if (editing.platform === "marketplace") {
        payload.settings = {
          tenant_slug: values.tenant_slug?.trim() || "",
          erp_business_id: values.erp_business_id?.trim() || "",
        };
      }
      await EcommerceService.updateExternalConfig(editing.id, payload);
      message.success("Integration updated");
      setEditing(null);
      load();
    } catch (e) {
      const data = e.response?.data;
      const first = data && typeof data === "object" ? Object.values(data).flat()[0] : null;
      message.error(first || data?.error || "Failed to update integration");
    } finally {
      setSaving(false);
    }
  };

  const handleResync = async (config) => {
    setSyncingId(config.id);
    try {
      await EcommerceService.resyncExternalConfig(config.id);
      message.success("Sync queued — published products and stock will be pushed.");
      load();
    } catch (e) {
      const data = e.response?.data;
      message.error(data?.error || data?.detail || "Failed to queue sync");
    } finally {
      setSyncingId(null);
    }
  };

  const handleDelete = async (config) => {
    try {
      await EcommerceService.deleteExternalConfig(config.id);
      message.success("Integration removed");
      load();
    } catch {
      message.error("Failed to remove integration");
    }
  };

  const isMarketplaceConfig = editing?.platform === "marketplace";

  return (
    <EcommerceSideBarLayout>
      <div className="space-y-4">
        <Alert
          type="info"
          showIcon
          message="Where do these keys come from?"
          description={
            <span>
              Shopify and WooCommerce credentials are generated in those platforms. Sartorial Marketplace service keys are
              generated in Sartorial Ecommerce under Dashboard → ERP Link, not in this ERP admin.{" "}
              <Link to="/store/integrations/guide">Open the credentials guide</Link>.
            </span>
          }
        />
        <Card title="Connect a store">
          <Form
            form={form}
            layout="vertical"
            initialValues={{ platform: "shopify", is_enabled: true, sync_enabled: true }}
            onFinish={handleCreate}
          >
            <Form.Item name="store" label="Store" rules={[{ required: true }]}><Select options={stores.map((s) => ({ value: s.id, label: `${s.store_name} (${s.store_slug})` }))} /></Form.Item>
            <Form.Item name="platform" label="Platform" rules={[{ required: true }]}><Select options={PLATFORM_OPTIONS} /></Form.Item>
            <Form.Item
              name="store_url"
              label="Store URL"
              rules={[{ required: true, message: isMarketplace ? "Enter the marketplace API base URL" : "Enter the store URL" }]}
            >
              <Input placeholder={isMarketplace ? "http://127.0.0.1:8001" : "https://myshop.myshopify.com or https://example.com"} />
            </Form.Item>
            {!isMarketplace && (
              <>
                <Form.Item name="api_key" label="API Key / Consumer Key"><Input /></Form.Item>
                <Form.Item name="api_secret" label="API Secret / Consumer Secret"><Input.Password /></Form.Item>
              </>
            )}
            <Form.Item
              name="access_token"
              label={isMarketplace ? "Marketplace service key (sk_…)" : "Access Token (Shopify)"}
              extra={
                isMarketplace
                  ? "Generate in Sartorial Ecommerce → Dashboard → ERP Link. Link My ERP shows a key once; New Sync Key appears after linking."
                  : undefined
              }
              rules={isMarketplace ? [{ required: true, message: "Enter the marketplace service key" }] : []}
            >
              <Input.Password />
            </Form.Item>
            {isMarketplace && (
              <Alert
                type="info"
                showIcon
                className="mb-4"
                message="About your Sartorial Seller ID"
                description={
                  <div className="space-y-1">
                    <div>
                      This identifier is entered in Sartorial Ecommerce → ERP Link and reused here. The ERP does not generate
                      or fetch it automatically.
                    </div>
                    {erpUserId ? (
                      <div>
                        Use your ERP user UUID as your Sartorial Seller ID:{" "}
                        <Typography.Text code copyable={{ text: erpUserId }}>{erpUserId}</Typography.Text>.{" "}
                        <Button type="link" size="small" onClick={useErpUserId}>Use this ID</Button>
                      </div>
                    ) : (
                      <div>Use an existing ERP user UUID or any stable identifier agreed with the marketplace.</div>
                    )}
                  </div>
                }
              />
            )}
            <Form.Item name="webhook_secret" label="Webhook secret (HMAC)"><Input.Password /></Form.Item>
            {isMarketplace && (
              <>
                <Form.Item
                  name={["settings", "tenant_slug"]}
                  label="Marketplace tenant slug"
                  rules={[{ required: true, message: "Enter the marketplace tenant slug" }]}
                >
                  <Input placeholder="my-store" />
                </Form.Item>
                <Form.Item
                  name={["settings", "erp_business_id"]}
                  label="Sartorial Seller ID"
                  rules={[{ required: true, message: "Enter the Sartorial Seller ID used in ERP Link" }]}
                >
                  <Input placeholder="e.g. SELLER-8842 or your ERP user UUID" />
                </Form.Item>
                <p className="text-xs text-gray-500">
                  Leave the webhook secret blank to use the server MARKETPLACE_API_KEY.{" "}
                  <Link to="/store/integrations/guide">Need the service key?</Link>
                </p>
              </>
            )}
            <Form.Item name="is_enabled" label="Enabled" valuePropName="checked"><Switch /></Form.Item>
            <Form.Item name="sync_enabled" label="Sync inventory automatically" valuePropName="checked"><Switch /></Form.Item>
            <Button type="primary" htmlType="submit">Save integration</Button>
          </Form>
        </Card>
        <Card title="Connected integrations">
          <Table rowKey="id" dataSource={configs} columns={[
            { title: "Platform", dataIndex: "platform", render: (v) => <Tag>{v}</Tag> },
            { title: "URL", dataIndex: "store_url" },
            { title: "Tenant", dataIndex: ["settings", "tenant_slug"], render: (v) => v || "—" },
            {
              title: "Service key",
              key: "serviceKey",
              render: (_, c) =>
                c.access_token_masked ? (
                  <Tag color="blue">{c.access_token_masked}</Tag>
                ) : (
                  <Tag color="red">not set</Tag>
                ),
            },
            { title: "Enabled", dataIndex: "is_enabled", render: (v) => v ? "Yes" : "No" },
            { title: "Sync", dataIndex: "sync_enabled", render: (v) => v ? "Yes" : "No" },
            { title: "Last synced", dataIndex: "last_synced_at", render: (v) => v ? new Date(v).toLocaleString() : "—" },
            {
              title: "Actions",
              key: "actions",
              render: (_, c) => (
                <Space>
                  <Button size="small" onClick={() => openEdit(c)}>Edit</Button>
                  <Button size="small" loading={syncingId === c.id} onClick={() => handleResync(c)}>Sync now</Button>
                  <Popconfirm title="Remove this integration?" onConfirm={() => handleDelete(c)}>
                    <Button size="small" danger>Remove</Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]} />
        </Card>
        <Card title="Sync errors (DLQ)">
          <Table rowKey="id" dataSource={errors} columns={[
            { title: "Platform", dataIndex: "platform" },
            { title: "Entity", dataIndex: "entity_type" },
            { title: "Error", dataIndex: "error_message", ellipsis: true },
            { title: "Resolved", dataIndex: "resolved", render: (v) => v ? <Tag color="green">Yes</Tag> : <Tag color="red">No</Tag> },
            { title: "Created", dataIndex: "created_at", render: (v) => v ? new Date(v).toLocaleDateString() : "—" },
          ]} />
        </Card>

        <Modal
          open={Boolean(editing)}
          title={`Edit integration${editing ? ` — ${editing.platform}` : ""}`}
          onCancel={() => setEditing(null)}
          onOk={() => editForm.submit()}
          confirmLoading={saving}
          okText="Save changes"
          destroyOnClose
        >
          <Form form={editForm} layout="vertical" onFinish={handleUpdate}>
            <Form.Item name="store_url" label="Store URL" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item
              name="access_token"
              label={isMarketplaceConfig ? "Replace service key (sk_…)" : "Replace access token"}
              extra="Leave blank to keep the current key."
            >
              <Input.Password placeholder="••••••••  (unchanged)" />
            </Form.Item>
            <Form.Item name="webhook_secret" label="Replace webhook secret" extra="Leave blank to keep the current secret.">
              <Input.Password placeholder="••••••••  (unchanged)" />
            </Form.Item>
            {isMarketplaceConfig && (
              <>
                <Form.Item name="tenant_slug" label="Marketplace tenant slug" rules={[{ required: true }]}>
                  <Input />
                </Form.Item>
                <Form.Item name="erp_business_id" label="Sartorial Seller ID" rules={[{ required: true }]}>
                  <Input />
                </Form.Item>
              </>
            )}
            <div className="flex gap-6">
              <Form.Item name="is_enabled" label="Enabled" valuePropName="checked"><Switch /></Form.Item>
              <Form.Item name="sync_enabled" label="Sync automatically" valuePropName="checked"><Switch /></Form.Item>
            </div>
          </Form>
        </Modal>
      </div>
    </EcommerceSideBarLayout>
  );
};

export default StoreIntegrations;
