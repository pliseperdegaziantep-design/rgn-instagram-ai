export const dbState: { ready: boolean; error: string | null } = { ready: !!process.env.VITEST, error: null };
