const STOREFRONT_DOMAIN_SUFFIX = ".ecommerce.sartorialsmart.com";
const LEGACY_STOREFRONT_BASE = "https://sartorialsmart.com/store";

export const getStoreSlug = (store) => store?.store_slug || store?.slug || "";

export const storefrontUrl = (store) => {
  const customDomain = store?.custom_domain || store?.domain;
  if (customDomain) return `https://${customDomain}`;
  const slug = getStoreSlug(store);
  return slug ? `https://${slug}${STOREFRONT_DOMAIN_SUFFIX}` : "";
};

export const legacyStoreUrl = (store) => {
  const slug = getStoreSlug(store);
  return slug ? `${LEGACY_STOREFRONT_BASE}/${slug}` : "";
};
