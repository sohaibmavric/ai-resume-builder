/**
 * Imported first by main.ts, so values in backend/.env are visible to every module evaluated afterwards (including
 * decorator-time settings such as the upload size limit). Real environment variables always win.
 */
if (process.env.NODE_ENV !== 'test') {
  try {
    process.loadEnvFile();
  } catch {
    // No env file: rely on the process environment (containers, CI).
  }
}

export {};
