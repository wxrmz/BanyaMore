export type AdminRole = 'admin' | 'owner' | 'director' | 'copy' | 'worker';

export type WorkerPermissions = { cleaning: boolean; kitchen: boolean; schedule?: boolean };

export type AdminAccess = {
  fullReports: boolean;
  periodReports: boolean;
  copyTextsOnly: boolean;
};

const ACCESS_BY_ROLE: Record<AdminRole, AdminAccess> = {
  admin: {
    fullReports: false,
    periodReports: false,
    copyTextsOnly: false,
  },
  owner: {
    fullReports: true,
    periodReports: true,
    copyTextsOnly: false,
  },
  director: {
    fullReports: true,
    periodReports: true,
    copyTextsOnly: false,
  },
  copy: {
    fullReports: false,
    periodReports: false,
    copyTextsOnly: true,
  },
  worker: {
    fullReports: false,
    periodReports: false,
    copyTextsOnly: false,
  },
};

export const getAdminAccess = (role: AdminRole): AdminAccess => ACCESS_BY_ROLE[role];

export const getAdminRoleLabel = (role: AdminRole) => ({
  admin: 'Администратор',
  owner: 'Владелец',
  director: 'Директор',
  copy: 'Тексты занятости',
  worker: 'Работник',
})[role];
