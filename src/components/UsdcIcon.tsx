/** Small inline USDC mark. Replaces a full icon-library import that added about 17 MB to the dev preview. */
export function UsdcIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="USDC">
      <circle cx="16" cy="16" r="16" fill="#2775CA" />
      <text x="16" y="22.5" textAnchor="middle" fontSize="19" fontWeight="700" fill="#fff" fontFamily="sans-serif">$</text>
    </svg>
  )
}
