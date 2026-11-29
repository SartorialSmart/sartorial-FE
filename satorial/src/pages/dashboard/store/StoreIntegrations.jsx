import { useEffect, useState } from "react";
import { Alert, Card, Form, Input, Select, Switch, Button, Table, Tag, message } from "antd";
import { Link } from "react-router-dom";
import EcommerceService from "../../../services/EcommerceService";
import EcommerceSideBarLayout from "../../../components/navs/EcommerceSideBarLayout";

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
  const platform = Form.useWatch("platform", form) || "shopify";
  const isMarketplace = platform === "marketplace";

  const load = async () => {
    const st = await EcommerceService.listStores().catch(() => []);
    setStores(Array.isArray(st) ? st : st.results || []);
    const cfg = await EcommerceService.listExternalConfigs().catch(() => []);
    setConfigs(Array.isArray(cfg) ? cfg : cfg.results || []);
    const err = await EcommerceService.listSyncErrors().catch(() => []);
    setErrors(Array.isArray(err) ? err : err.results || []);
  };
  useEffect(() => { load(); }, []);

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
      message.error(e.response?.data?.error || JSON.stringify(e.response?.data) || "Failed");
    }
  };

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
              generated in the marketplace dashboard. <Link to="/store/integrations/guide">Open the credentials guide</Link>.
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
              extra={isMarketplace ? "Generate in the marketplace dashboard under ERP Link → New Sync Key. Shown once." : undefined}
              rules={isMarketplace ? [{ required: true, message: "Enter the marketplace service key" }] : []}
            >
              <Input.Password />
            </Form.Item>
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
                  label="ERP business ID"
                  rules={[{ required: true, message: "Enter the ERP organization user ID" }]}
                >
                  <Input placeholder="Organization user UUID" />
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
            { title: "Enabled", dataIndex: "is_enabled", render: (v) => v ? "Yes" : "No" },
            { title: "Sync", dataIndex: "sync_enabled", render: (v) => v ? "Yes" : "No" },
            { title: "Last synced", dataIndex: "last_synced_at", render: (v) => v ? new Date(v).toLocaleString() : "—" },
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
      </div>
    </EcommerceSideBarLayout>
  );
};

export default StoreIntegrations;
