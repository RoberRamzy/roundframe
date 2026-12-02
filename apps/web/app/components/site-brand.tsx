import Link from "next/link";

export function SiteBrand({ href = "/" }: { href?: string }) {
  return <Link className="wordmark" href={href} prefetch={false}>
    <span className="brand-icon" aria-hidden="true"><span/><span/><span/><span/></span>
    <bdi>Roundframe</bdi>
  </Link>;
}
