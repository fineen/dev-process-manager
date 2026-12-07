export function validateEnvironment(env: unknown): string | null {
  if (env === undefined) return null
  if (!env || typeof env !== 'object' || Array.isArray(env)) return '环境变量格式无效'
  for (const [name, value] of Object.entries(env)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      return '环境变量名只能包含字母、数字和下划线，且不能以数字开头'
    }
    if (typeof value !== 'string' || value.includes('\0')) return '环境变量值必须是文本，且不能包含空字符'
  }
  return null
}
