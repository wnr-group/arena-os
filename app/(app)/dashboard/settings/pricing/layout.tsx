/**
 * No plan gate of its own: the index page sends the visitor to the first
 * Pricing & Offers page their plan includes, and each of those has its own gate.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
