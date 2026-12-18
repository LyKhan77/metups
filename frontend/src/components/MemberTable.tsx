"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { initials } from "@/lib/names";
import { speakerKeyFor } from "@/lib/speakers";
import type { AdminUser } from "@/lib/types";
import Avatar from "./Avatar";
import Button from "./Button";
import Dialog from "./Dialog";
import Icon from "./Icon";
import ConfirmDialog from "./ConfirmDialog";
import Input from "./Input";
import Select from "./Select";
import Tag from "./Tag";
import { useMe } from "@/lib/me";
import s from "./MemberTable.module.css";
import { useT } from "@/i18n/provider";

const MIN_PASSWORD = 8;
const ROLE_KEY = { admin: "role.admin", member: "role.member" } as const;

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; users: AdminUser[] };
type Role = AdminUser["role"];

function InviteForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = {
      name: name.trim() ? undefined : t("memberTable.name_required"),
      email: /^\S+@\S+\.\S+$/.test(email.trim()) ? undefined : t("memberTable.email_invalid"),
      password: password.length >= MIN_PASSWORD ? undefined : t("memberTable.password_min", { min: MIN_PASSWORD }),
    };
    setErrors(found);
    if (found.name || found.email || found.password) return;
    setBusy(true);
    setFailure(null);
    try {
      await apiFetch("/admin/users", { method: "POST", json: { name: name.trim(), email: email.trim(), password, role } });
      onDone();
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) setFailure(err instanceof ApiError ? err.detail : t("memberTable.invite_failed"));
      setBusy(false);
    }
  }

  return (
    <form className={s.form} onSubmit={submit} noValidate>
      <Input label={t("memberTable.nama")} value={name} error={errors.name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      <Input label={t("memberTable.email")} type="email" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
      <Input
        label={t("memberTable.kata_sandi_awal")}
        type="password"
        value={password}
        error={errors.password}
        help={t("memberTable.help_initial_password")}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="new-password"
      />
      <Select label={t("memberTable.peran")} value={role} onChange={(e) => setRole(e.target.value as Role)}>
        <option value="member">{t("memberTable.anggota")}</option>
        <option value="admin">{t("memberTable.admin")}</option>
      </Select>
      {failure && (
        <p className={s.error} role="alert">
          {failure}
        </p>
      )}
      <div className={s.actions}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t("memberTable.batal")}
        </Button>
        <Button type="submit" loading={busy}>
          {t("memberTable.undang")}
        </Button>
      </div>
    </form>
  );
}

function ManageForm({ user, isSelf, onDone, onCancel }: { user: AdminUser; isSelf: boolean; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<Role>(user.role);
  const [active, setActive] = useState(user.active);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ name?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const changes: Record<string, unknown> = {};
  if (name.trim() !== user.name) changes.name = name.trim();
  if (role !== user.role) changes.role = role;
  if (active !== user.active) changes.active = active;
  if (password) changes.password = password;
  const changed = Object.keys(changes).length > 0;
  const losesAdmin = isSelf && (changes.role === "member" || changes.active === false);

  async function send() {
    setConfirming(false);
    setBusy(true);
    setFailure(null);
    try {
      await apiFetch(`/admin/users/${user.id}`, { method: "PATCH", json: changes });
      onDone();
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) setFailure(err instanceof ApiError ? err.detail : t("memberTable.save_failed"));
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = {
      name: "name" in changes && !name.trim() ? t("memberTable.name_required") : undefined,
      password: password && password.length < MIN_PASSWORD ? t("memberTable.password_min", { min: MIN_PASSWORD }) : undefined,
    };
    setErrors(found);
    if (found.name || found.password || !changed) return;
    if (losesAdmin) setConfirming(true);
    else void send();
  }

  return (
    <form className={s.form} onSubmit={submit} noValidate>
      <Input label={t("memberTable.nama")} value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
      <Select label={t("memberTable.peran")} value={role} onChange={(e) => setRole(e.target.value as Role)}>
        <option value="member">{t("memberTable.anggota")}</option>
        <option value="admin">{t("memberTable.admin")}</option>
      </Select>
      <div>
        <label className={s.check}>
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          {t("memberTable.akun_aktif")}
        </label>
        {!active && <p className={s.note}>{t("memberTable.anggota_nonaktif_tidak_bisa_masuk")}</p>}
      </div>
      <Input
        label={t("memberTable.kata_sandi_baru")}
        type="password"
        value={password}
        error={errors.password}
        help={t("memberTable.help_new_password")}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="new-password"
      />
      {failure && (
        <p className={s.error} role="alert">
          {failure}
        </p>
      )}
      <div className={s.actions}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t("memberTable.batal")}
        </Button>
        <Button type="submit" disabled={!changed} loading={busy}>
          {t("memberTable.simpan")}
        </Button>
      </div>
      <ConfirmDialog open={confirming} title={t("memberTable.kehilangan_akses_admin")} confirmLabel={t("memberTable.continue")} onConfirm={() => void send()} onCancel={() => setConfirming(false)}>
        {t("memberTable.kamu_akan_menurunkan_atau_menonaktifkan")}
      </ConfirmDialog>
    </form>
  );
}

export default function MemberTable() {
  const t = useT();
  const me = useMe();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [inviting, setInviting] = useState(false);
  const [managing, setManaging] = useState<AdminUser | null>(null);

  const fetchUsers = useCallback(() => {
    apiFetch<AdminUser[]>("/admin/users")
      .then((users) => setLoad({ status: "ready", users }))
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setLoad({ status: "error" });
      });
  }, []);

  useEffect(fetchUsers, [fetchUsers]);

  if (load.status === "loading") {
    return (
      <p className={s.muted} role="status">
        {t("memberTable.memuat_anggota")}
      </p>
    );
  }
  if (load.status === "error") {
    return (
      <div role="alert">
        <p className={s.muted}>{t("memberTable.tidak_bisa_memuat_anggota")}</p>
        <Button
          variant="ghost"
          onClick={() => {
            setLoad({ status: "loading" });
            fetchUsers();
          }}
        >
          {t("memberTable.coba_lagi")}
        </Button>
      </div>
    );
  }

  const { users } = load;
  const done = () => {
    setInviting(false);
    setManaging(null);
    fetchUsers();
  };

  return (
    <section aria-labelledby="anggota-judul">
      <div className={s.head}>
        <h2 id="anggota-judul" className={s.heading}>
          {t("memberTable.anggota")} <span className={`${s.count} num`}>{t("memberTable.count", { count: users.length })}</span>
        </h2>
        <Button onClick={() => setInviting(true)}>
          <Icon name="plus" size={16} />
          {t("memberTable.undang_anggota")}
        </Button>
      </div>
      <table className={s.table} aria-label={t("memberTable.daftar_anggota")}>
        <thead>
          <tr>
            <th>{t("memberTable.nama")}</th>
            <th>{t("memberTable.peran")}</th>
            <th>{t("memberTable.suara")}</th>
            <th>{t("memberTable.status")}</th>
            <th>
              <span className={s.sr}>{t("memberTable.aksi")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} data-inactive={!u.active || undefined}>
              <td>
                <span className={s.who}>
                  <Avatar speaker={speakerKeyFor(u.id)} initials={initials(u.name)} />
                  <span>
                    <span className={s.name}>{u.name}</span>
                    {u.id === me.id && <span className={s.you}> {t("memberTable.kamu")}</span>}
                    <span className={s.email}>{u.email}</span>
                  </span>
                </span>
              </td>
              <td>{t(ROLE_KEY[u.role])}</td>
              <td>{u.has_voice ? <Tag tone="success">{t("memberTable.terdaftar")}</Tag> : <Tag tone="warning">{t("memberTable.belum_daftar")}</Tag>}</td>
              <td>{u.active ? t("memberTable.active") : t("memberTable.inactive")}</td>
              <td>
                <Button variant="ghost" size="sm" onClick={() => setManaging(u)}>
                  {t("memberTable.kelola")}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <Dialog open={inviting} title={t("memberTable.undang_anggota")} onClose={() => setInviting(false)}>
        <InviteForm onDone={done} onCancel={() => setInviting(false)} />
      </Dialog>
      <Dialog open={managing !== null} title={managing ? t("memberTable.manage", { name: managing.name }) : ""} onClose={() => setManaging(null)}>
        {managing && <ManageForm user={managing} isSelf={managing.id === me.id} onDone={done} onCancel={() => setManaging(null)} />}
      </Dialog>
    </section>
  );
}
