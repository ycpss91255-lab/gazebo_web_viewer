export function reportStatus(status, message) {
  const isError = ['error', 'disconnected', 'ended', 'never-started', 'auth-rejected'].includes(status);
  const text = `[gazebo] ${message}`;
  if (isError) console.error(text);
  else console.info(text);
  return isError;
}
