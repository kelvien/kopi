const cookieName = 'kopi-phone';
const maxAge = 30 * 24 * 60 * 60;

export function getStoredPhone() {
  const cookie = document.cookie.split('; ').find((part) => part.startsWith(`${cookieName}=`));
  const phone = cookie?.slice(cookieName.length + 1);
  return /^\+\d{11}$/.test(phone ?? '') ? phone : null;
}

export function clearStoredPhone() {
  document.cookie = `${cookieName}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function storePhone(phone) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${cookieName}=${phone}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  if (getStoredPhone() !== phone) {
    throw new Error('Unable to save your phone number. Enable cookies and try again.');
  }
}
