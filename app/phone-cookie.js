const cookieName = 'kopi-phone';
const maxAge = 30 * 24 * 60 * 60;
const phonePattern = /^\+\d{11}$/;

function normalizeName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && name.length <= 80 ? name : null;
}

export function getStoredCustomer() {
  const cookie = document.cookie.split('; ').find((part) => part.startsWith(`${cookieName}=`));
  const value = cookie?.slice(cookieName.length + 1);
  if (!value) return null;
  if (phonePattern.test(value)) return { phone: value, name: null, passcode: null };
  let customer;
  try {
    customer = JSON.parse(decodeURIComponent(value));
  } catch (error) {
    if (!(error instanceof URIError || error instanceof SyntaxError)) throw error;
    return null;
  }
  if (typeof customer?.phone !== 'string' || !phonePattern.test(customer.phone)) return null;
  const passcode = typeof customer.passcode === 'string' && customer.passcode ? customer.passcode : null;
  return { phone: customer.phone, name: normalizeName(customer.name), passcode };
}

export function clearStoredPhone() {
  document.cookie = `${cookieName}=; Path=/; Max-Age=0; SameSite=Lax`;
}

// passcode is the admin promo code. Admin numbers need it on every request, so it's kept with the phone.
export function storeCustomer(phone, name, passcode = null) {
  const publicName = normalizeName(name);
  const value = encodeURIComponent(JSON.stringify(passcode ? { phone, name: publicName, passcode } : { phone, name: publicName }));
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${cookieName}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  const stored = getStoredCustomer();
  if (!stored || stored.phone !== phone || stored.name !== publicName || stored.passcode !== (passcode || null)) {
    throw new Error('Unable to save your phone number. Enable cookies and try again.');
  }
  return stored;
}
