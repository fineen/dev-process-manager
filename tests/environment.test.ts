import { describe, expect, it } from 'vitest'
import { validateEnvironment } from '../shared/environment'

describe('环境变量校验', () => {
  it('兼容未设置变量，允许多个变量、空值及特殊字符', () => {
    expect(validateEnvironment(undefined)).toBeNull()
    expect(validateEnvironment({})).toBeNull()
    expect(validateEnvironment({ NODE_ENV: 'development', _PORT2: '', TOKEN: ' a=b $HOME 中文 ' })).toBeNull()
  })

  it('拒绝非法变量名、值和数据格式', () => {
    for (const env of [null, [], 'PORT=3000', { '': 'x' }, { '2PORT': 'x' }, { 'A=B': 'x' },
      { 'A-B': 'x' }, { PORT: 3000 }, { TOKEN: 'a\0b' }]) {
      expect(validateEnvironment(env)).not.toBeNull()
    }
  })
})
