import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Col, Row, Statistic, Table, Tag, Typography } from "antd";
import { Link } from "react-router-dom";
import EcommerceService from "../../../services/EcommerceService";
import EcommerceSideBarLayout from "../../../components/navs/EcommerceSideBarLayout";
import { getStoreSlug, storefrontUrl } from "../../../utils/storefrontUrls";

const { Text } = Typography;

const asArray = (value) => (Array.isArray(value) ? value : value?.results || []);
const configStore = (config) => config?.store?.id ?? config?.store;
const errorStore = (error) => error?.store?.id ?? error?.store ?? error?.store_id;

const MarketplaceDashboard = () => {
  const [stores, setStores] = useState([]);
  const [configs, setConfigs] = useState([]);
  const [errors, setErrors] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [st, cfg, err] = await Promise.all([
          EcommerceService.listStores().catch(() => []),
          EcommerceService.listExternalConfigs().catch(() => []),
          EcommerceService.listSyncErrors().catch(() => []),
        ]);
        if (!active) return;
        setStores(asArray(st));
        setConfigs(asArray(cfg));
        setErrors(asArray(err));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => {
    const storesById = new Map(stores.map((store) => [String(store.id), store]));
    const marketplace = configs.filter((config) => config.platform === "marketplace");
    const marketplaceIds = new Set(marketplace.map((config) => String(configStore(config))));
    const unresolved = errors.filter(
      (error) =>
        !error.resolved &&
        (error.platform === "marketplace" || marketplaceIds.has(String(errorStore(error)))),
    );

    return marketplace.map((config) => {
      const id = String(configStore(config));
      const store = storesById.get(id);
      const slug = getStoreSlug(store) || config.settings?.tenant_slug || "";
      const url = storefrontUrl(store || { store_slug: slug });
      const errorCount = unresolved.filter(
        (error) => error.platform === "marketplace" && String(errorStore(error)) === id,
      );

      return {
        key: config.id ?? id,
        config,
        store,
        slug,
        url,
        errorCount: errorCount.length,
        unresolvedErrors: errorCount,
      };
    });
  }, [stores, configs, errors]);

  const activeSyncs = rows.filter((row) => row.config.is_enabled && row.config.sync_enabled).length;
  const customDomains = rows.filter((row) => row.store?.custom_domain).length;
  const unresolvedCount = rows.reduce((total, row) => total + row.errorCount, 0);

  const columns = [
    {
      title: "Store",
      key: "store",
      render: (_, row) => (
        <div>
          <div className="font-medium">{row.store?.store_name || "Unknown store"}</div>
          <Text type="secondary" code>
            {row.slug || "—"}
          </Text>
        </div>
      ),
    },
    {
      title: "Storefront URL",
      key: "url",
      render: (_, row) =>
        row.url ? (
          <Text copyable ellipsis className="text-xs">
            {row.url}
          </Text>
        ) : (
          "—"
        ),
    },
    {
      title: "Service key",
      key: "serviceKey",
      render: (_, row) => {
        // access_token is write-only on the API; the masked value is what we get.
        const masked = row.config.access_token_masked;
        return (
          <Tag color={masked ? "blue" : "red"}>
            {masked ? `Service key: ${masked}` : "Service key: not set"}
          </Tag>
        );
      },
    },
    {
      title: "Marketplace tenant",
      key: "tenant",
      render: (_, row) => row.config.settings?.tenant_slug || "—",
    },
    {
      title: "Sartorial Seller ID",
      key: "businessId",
      render: (_, row) => row.config.settings?.erp_business_id || "—",
    },
    {
      title: "Domain",
      key: "domain",
      render: (_, row) =>
        row.store?.custom_domain ? (
          <Tag color={row.store.domain_verified ? "green" : "orange"}>
            {row.store.custom_domain}
          </Tag>
        ) : (
          <Text type="secondary">Marketplace subdomain</Text>
        ),
    },
    {
      title: "Sync",
      key: "sync",
      render: (_, row) => (
        <div className="space-y-1">
          <Tag color={row.config.is_enabled ? "green" : "default"}>
            {row.config.is_enabled ? "Enabled" : "Disabled"}
          </Tag>
          <Tag color={row.config.sync_enabled ? "blue" : "default"}>
            {row.config.sync_enabled ? "Auto inventory" : "Manual"}
          </Tag>
        </div>
      ),
    },
    {
      title: "Open errors",
      key: "errors",
      render: (_, row) =>
        row.errorCount ? <Tag color="red">{row.errorCount}</Tag> : <Text type="secondary">—</Text>,
    },
    {
      title: "Last synced",
      key: "lastSynced",
      render: (_, row) =>
        row.config.last_synced_at
          ? new Date(row.config.last_synced_at).toLocaleString()
          : "Never",
    },
  ];

  return (
    <EcommerceSideBarLayout>
      <div className="space-y-4">
        <Alert
          type="info"
          showIcon
          message="Sartorial Marketplace connections"
          description={
            <span>
              Service keys are issued in Sartorial Ecommerce under Dashboard → ERP Link; New Sync Key appears after linking.{" "}
              <Link to="/store/integrations/guide">Read the credentials guide</Link> or{" "}
              <Link to="/store/integrations">manage integrations</Link>.
            </span>
          }
        />
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} lg={6}>
            <Card>
              <Statistic title="Connections" value={rows.length} />
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Card>
              <Statistic title="Active syncs" value={activeSyncs} />
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Card>
              <Statistic title="Custom domains" value={customDomains} />
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Card>
              <Statistic title="Open sync errors" value={unresolvedCount} />
            </Card>
          </Col>
        </Row>
        <Card
          title="Connected marketplaces"
          extra={
            <Link to="/store/integrations">
              <Button type="primary">Connect integration</Button>
            </Link>
          }
        >
          <Table
            rowKey="key"
            loading={loading}
            dataSource={rows}
            columns={columns}
            scroll={{ x: 1200 }}
            pagination={false}
          />
        </Card>
        <Card title="Recent marketplace sync errors">
          <Table
            rowKey="id"
            dataSource={errors.filter((error) => error.platform === "marketplace")}
            pagination={false}
            columns={[
              { title: "Store", dataIndex: "store_name", render: (value) => value || "—" },
              { title: "Entity", dataIndex: "entity_type" },
              { title: "Error", dataIndex: "error_message", ellipsis: true },
              {
                title: "Resolved",
                dataIndex: "resolved",
                render: (value) =>
                  value ? <Tag color="green">Yes</Tag> : <Tag color="red">No</Tag>,
              },
              {
                title: "Created",
                dataIndex: "created_at",
                render: (value) => (value ? new Date(value).toLocaleString() : "—"),
              },
            ]}
          />
        </Card>
      </div>
    </EcommerceSideBarLayout>
  );
};

export default MarketplaceDashboard;
