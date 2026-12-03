function generateOrderCode() {
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  const alphaPart = Math.random().toString(36).substring(2, 4).toUpperCase();
  return `SBK-${randomPart}${alphaPart}`;
}

module.exports = generateOrderCode;