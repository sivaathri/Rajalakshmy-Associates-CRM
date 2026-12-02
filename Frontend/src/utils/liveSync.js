const domainVersions = Object.create(null);
const domainListeners = new Set();

export const emitDomainChange = (...domains) => {
  const valid = domains.filter(Boolean);
  if (valid.length === 0) return;

  valid.forEach((d) => {
    domainVersions[d] = (domainVersions[d] || 0) + 1;
  });

  domainListeners.forEach((listener) => {
    try {
      listener(valid);
    } catch {}
  });
};

export const getDomainVersion = (domain) => domainVersions[domain] || 0;

export const subscribeLiveDomains = (domains, callback) => {
  const targetSet = new Set((domains || []).filter(Boolean));
  if (targetSet.size === 0 || typeof callback !== 'function') {
    return () => {};
  }

  const handler = (changedDomains) => {
    if (changedDomains.some((d) => targetSet.has(d))) {
      callback(changedDomains);
    }
  };

  domainListeners.add(handler);
  return () => {
    domainListeners.delete(handler);
  };
};
