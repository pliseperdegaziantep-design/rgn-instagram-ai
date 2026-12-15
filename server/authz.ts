// Rol → izin matrisi. Sunucu her istekte bunu uygular; arayüz yalnızca menüyü sadeleştirmek için okur.
export type Role = 'owner' | 'admin' | 'editor' | 'agent' | 'viewer';

export const PERMISSIONS = {
  'workspace.read': ['owner', 'admin', 'editor', 'agent', 'viewer'],
  'workspace.update': ['owner', 'admin'],
  'members.manage': ['owner', 'admin'],
  'knowledge.read': ['owner', 'admin', 'editor', 'agent', 'viewer'],
  'knowledge.write': ['owner', 'admin', 'editor'],
  'facts.write': ['owner', 'admin'],
  'tasks.run': ['owner', 'admin', 'editor', 'agent'],
  'content.read': ['owner', 'admin', 'editor', 'agent', 'viewer'],
  'content.write': ['owner', 'admin', 'editor'],
  'content.approve': ['owner', 'admin'],
  'approvals.decide': ['owner', 'admin'],
  'usage.read': ['owner', 'admin'],
  'audit.read': ['owner', 'admin'],
  'crm.read': ['owner', 'admin', 'editor', 'agent', 'viewer'],
  'crm.write': ['owner', 'admin', 'editor', 'agent'],
  'pricing.manage': ['owner', 'admin'],
  'quotes.create': ['owner', 'admin', 'editor', 'agent'],
  'inbox.read': ['owner', 'admin', 'editor', 'agent', 'viewer'],
  'inbox.reply': ['owner', 'admin', 'editor', 'agent'],
  'integrations.manage': ['owner', 'admin'],
  'automations.manage': ['owner', 'admin'],
  'reports.read': ['owner', 'admin', 'editor', 'viewer'],
  'research.write': ['owner', 'admin', 'editor'],
  'apikeys.manage': ['owner', 'admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Sahip',
  admin: 'Yönetici',
  editor: 'Editör',
  agent: 'Müşteri temsilcisi',
  viewer: 'Görüntüleyici',
};

export function can(role: Role | null | undefined, perm: Permission) {
  return !!role && (PERMISSIONS[perm] as readonly string[]).includes(role);
}

export function permissionsFor(role: Role) {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));
}
