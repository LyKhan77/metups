import Link from "next/link";
import type { MessageKey } from "@/i18n/core";
import { initials } from "@/lib/names";
import { ButtonLink } from "./Button";
import Icon, { type IconName } from "./Icon";
import LocaleSwitcher from "./LocaleSwitcher";
import LogoMark from "./LogoMark";
import s from "./Sidebar.module.css";
import { useT } from "@/i18n/provider";

export type SidebarUser = { name: string; role: "admin" | "member" };

type Item = { label: MessageKey; href: string; icon: IconName; ready: boolean; adminOnly?: boolean };

// `ready` menjadi true saat halaman tujuannya dikirim (lihat rencana kerja pemilik); sebelum itu item tampil nonaktif, bukan tautan mati.
const MAIN: Item[] = [
  { label: "sidebar.beranda", href: "/", icon: "home", ready: true },
  { label: "sidebar.rapat", href: "/meetings", icon: "calendar", ready: true },
  { label: "sidebar.tanya_comi", href: "/assistant", icon: "chat", ready: true },
];
const ACCOUNT: Item[] = [
  { label: "sidebar.suara_saya", href: "/voice", icon: "voice", ready: true },
  { label: "sidebar.pengaturan", href: "/admin", icon: "sliders", ready: true, adminOnly: true },
];

const ROLE_KEY = { admin: "role.admin", member: "role.member" } as const;

function isCurrent(href: string, pathname: string) {
  if (href === "/meetings") return pathname === href || (pathname.startsWith(`${href}/`) && !/^\/meetings\/new(\/|$)/.test(pathname)); // "Rapat baru" punya tombolnya sendiri
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavItem({ item, pathname }: { item: Item; pathname: string }) {
  const t = useT();
  const body = (
    <>
      <Icon name={item.icon} />
      <span className={s.label}>{t(item.label)}</span>
    </>
  );
  if (!item.ready) {
    return (
      <span className={`${s.link} ${s.disabled}`} aria-disabled="true" title={t("sidebar.segera_hadir")}>
        {body}
      </span>
    );
  }
  return (
    <Link className={s.link} href={item.href} aria-current={isCurrent(item.href, pathname) ? "page" : undefined}>
      {body}
    </Link>
  );
}

export default function Sidebar({ user, pathname, onLogout }: { user: SidebarUser; pathname: string; onLogout: () => void }) {
  const t = useT();
  return (
    <aside className={s.side}>
      <div className={s.brand}>
        <LogoMark size={24} />
        <span className={s.label}>{t("sidebar.metups")}</span>
      </div>
      <ButtonLink
        href="/meetings/new"
        variant="aura"
        size="lg"
        className={s.rekam}
        aria-current={pathname === "/meetings/new" ? "page" : undefined}
      >
        <Icon name="mic" />
        <span className={s.label}>{t("sidebar.rekam_rapat")}</span>
      </ButtonLink>
      <nav className={s.nav} aria-label={t("sidebar.utama")}>
        {MAIN.map((i) => (
          <NavItem key={i.label} item={i} pathname={pathname} />
        ))}
      </nav>
      <div className={s.foot}>
        <nav className={s.nav} aria-label={t("sidebar.akun")}>
          {ACCOUNT.filter((i) => !i.adminOnly || user.role === "admin").map((i) => (
            <NavItem key={i.label} item={i} pathname={pathname} />
          ))}
        </nav>
        <LocaleSwitcher className={s.locale} />
        <div className={s.me}>
          <span className={s.avatar} aria-hidden="true">
            {initials(user.name)}
          </span>
          <div className={s.who}>
            <b>{user.name}</b>
            <span>{t(ROLE_KEY[user.role])}</span>
          </div>
          <button type="button" className={s.logout} aria-label={t("sidebar.keluar")} title={t("sidebar.keluar")} onClick={onLogout}>
            <Icon name="logout" size={18} />
          </button>
        </div>
      </div>
    </aside>
  );
}
