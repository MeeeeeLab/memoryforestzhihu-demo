import Link from "next/link";

const destinations = [
  { href: "/", label: "首页" },
  { href: "/forest", label: "公共森林" },
  { href: "/my-forest", label: "我的森林" },
] as const;

type Destination = (typeof destinations)[number]["href"];

export default function Navigation({ active }: { active: Destination }) {
  return (
    <header className="site-header">
      <span className="wordmark">记忆森林</span>
      <nav aria-label="主导航">
        {destinations.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={active === href ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
