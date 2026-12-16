// Passwords for new accounts come from the platform's secure random source, never Math.random.
function pick(chars: string): string {
  // Rejection sampling keeps every character equally likely.
  const limit = 256 - (256 % chars.length);
  const buf = new Uint8Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return chars[buf[0] % chars.length];
  }
}

export function generateSecurePassword(length = 12): string {
  const letters = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%";
  let pwd = "";
  for (let i = 0; i < length - 2; i++) pwd += pick(letters + digits);
  return pwd + pick(symbols) + pick(digits);
}
