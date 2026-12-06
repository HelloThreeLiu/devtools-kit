import { describe, expect, test, afterAll } from 'vitest'
import { createDecipheriv, createVerify, createPublicKey, publicEncrypt, constants, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse, isAbsolute } from 'node:path'
import { FORMAT_ALGOS } from '../src/utils/convert/fileHash.js'

/* 真实 preload.js 冒烟（此前 preload 从未纳入测试，rsaGenerateKeyPair 漏挂 services 的缺陷正是盲区）。
   Node 环境 stub window / utools 全局后按副作用加载，node:crypto 可用（与 uTools 宿主同基座）。 */
const TMP_DIR = join(tmpdir(), 'dtk-preload-test')
mkdirSync(TMP_DIR, { recursive: true })

afterAll(() => {
  try {
    rmSync(TMP_DIR, { recursive: true, force: true }) // 测试临时目录清理（审查 M-7）
  } catch (e) {
    /* 清理失败不影响测试结论 */
  }
})

globalThis.utools = {
  getPluginLocalDataPath: () => TMP_DIR,
  /** 保存对话框 stub：preload 自主弹出（审核必改项），测试经全局变量控制返回值 */
  showSaveDialog(opts) {
    globalThis.__lastSaveDialogOpts = opts
    return globalThis.__saveDialogResult
  },
  onPluginReady() {},
  onPluginEnter() {},
  onPluginOut() {},
  setSubInput() {
    return true
  },
  removeSubInput() {},
  setSubInputValue() {},
}
globalThis.window = { services: null }

await import('../public/preload.js')
const services = globalThis.window.services

const ALL_ACTIONS = [
  'hash',
  'rsaGenerateKeyPair',
  'rsaExtractPublic',
  'rsaPublicEncrypt',
  'rsaPrivateDecrypt',
  'rsaSign',
  'rsaVerify',
  'historyRead',
  'historyWrite',
  'historyPath',
  'saveFile',
  'hashFile',
  'hashProgress',
  'cancelHash',
  'pickFiles',
]

describe('preload 动作清单完整性（真机反馈：rsaGenerateKeyPair 漏挂 services 回归）', () => {
  test('全部业务动作都挂在 services 上且为函数', () => {
    expect(services).not.toBeNull()
    for (const m of ALL_ACTIONS) {
      expect(typeof services[m], `services.${m} 缺失`).toBe('function')
    }
  })

  test('__buildTag 存在（版本偏差诊断用）', () => {
    expect(typeof services.__buildTag).toBe('string')
    expect(services.__buildTag.length).toBeGreaterThan(0)
  })
})

describe('preload RSA 功能冒烟（node:crypto 真实路径）', () => {
  test('密钥对生成 → node:crypto 公钥加密 → preload 私钥解密往返', async () => {
    const kp = services.rsaGenerateKeyPair(2048)
    expect(kp.publicKey).toContain('-----BEGIN PUBLIC KEY-----')
    expect(kp.privateKey).toContain('-----BEGIN PRIVATE KEY-----')
    const cipher = publicEncrypt(
      { key: createPublicKey(kp.publicKey), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from('preload smoke 你好'),
    )
    const plain = services.rsaPrivateDecrypt(kp.privateKey, cipher.toString('base64'), 'oaep')
    expect(Buffer.from(plain, 'base64').toString('utf-8')).toBe('preload smoke 你好')
  })

  test('preload 签名 → node:crypto 验签通过；篡改失败', () => {
    const kp = services.rsaGenerateKeyPair(2048)
    const sig = services.rsaSign(kp.privateKey, 'preload sign', 'sha256')
    expect(createVerify('sha256').update('preload sign').verify(createPublicKey(kp.publicKey), sig, 'base64')).toBe(true)
    expect(createVerify('sha256').update('tampered').verify(createPublicKey(kp.publicKey), sig, 'base64')).toBe(false)
  })

  test('私钥提取公钥（导出结果可被 node:crypto 使用）', () => {
    const kp = services.rsaGenerateKeyPair(2048)
    const pub = services.rsaExtractPublic(kp.privateKey)
    const cipher = publicEncrypt(
      { key: createPublicKey(pub), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      randomBytes(32),
    )
    const plain = services.rsaPrivateDecrypt(kp.privateKey, cipher.toString('base64'), 'oaep')
    expect(plain.length).toBeGreaterThan(0)
  })

  test('哈希动作可用（既有能力回归）', () => {
    expect(services.hash('abc', 'md5')).toMatch(/^[0-9a-f]{32}$/)
  })

  test('动作清单与 services-mock 一致（两侧共同演进，防漏挂回归——真机 rsaGenerateKeyPair 缺口即此模式）', async () => {
    const mock = await import('../src/utils/services-mock.js')
    const preloadMethods = Object.keys(services)
      .filter((k) => typeof services[k] === 'function')
      .sort()
    const mockMethods = Object.keys(mock.default)
      .filter((k) => typeof mock.default[k] === 'function')
      .sort()
    expect(preloadMethods).toEqual(mockMethods)
    expect(preloadMethods).toContain('rsaGenerateKeyPair') // 真机缺口专项盯防
  })

  test('明文超长给出准确指引而非误导性密钥错误（审查 I-1 回归）', () => {
    const kp = services.rsaGenerateKeyPair(2048)
    const big = Buffer.from('a'.repeat(300), 'utf-8').toString('base64')
    expect(() => services.rsaPublicEncrypt(kp.publicKey, big, 'oaep')).toThrow('明文超长')
    expect(() => services.rsaPublicEncrypt(kp.publicKey, Buffer.from('a'.repeat(100)).toString('base64'), 'oaep')).not.toThrow()
  })

  test('未知哈希显式抛错（审查 M-6）', () => {
    const kp = services.rsaGenerateKeyPair(2048)
    expect(() => services.rsaSign(kp.privateKey, 'x', 'sha512')).toThrow('不支持的哈希算法')
  })

  test('非法输入走统一友好错误', () => {
    expect(() => services.rsaPublicEncrypt('not a pem', 'AAAA', 'oaep')).toThrow('RSA 操作失败')
  })
})

describe('preload saveFile（审核必改项回归：渲染进程不得指定写入路径）', () => {
  const savedFile = join(TMP_DIR, 'dialog-chosen.bin')

  test('保存位置由 preload 弹出宿主对话框取得：写入对话框返回路径，内容正确解码', () => {
    globalThis.__saveDialogResult = savedFile
    const ok = services.saveFile({
      title: '另存为文件',
      fileName: 'converted.png',
      base64: Buffer.from('dialog-save 你好').toString('base64'),
    })
    expect(ok).toBe(true)
    // 对话框收到的 defaultPath 仅是文件名建议（已剥离路径成分），真实路径由对话框返回
    expect(globalThis.__lastSaveDialogOpts.defaultPath).toBe('converted.png')
    expect(readFileSync(savedFile, 'utf-8')).toBe('dialog-save 你好')
  })

  test('旧签名 saveFile(filePath, base64) 显式拒绝：接口不接收路径参数', () => {
    expect(() => services.saveFile('C:\\Users\\evil\\overwrite.txt', 'AAAA')).toThrow('不接受路径参数')
    expect(() => services.saveFile('/any/existing/file', 'AAAA')).toThrow('不接受路径参数')
  })

  test('用户取消对话框（空返回值）→ false 且不写文件', () => {
    globalThis.__saveDialogResult = ''
    expect(services.saveFile({ base64: 'AAAA' })).toBe(false)
    globalThis.__saveDialogResult = undefined
    expect(services.saveFile({ base64: 'AAAA' })).toBe(false)
  })

  test('对话框返回已存在的目录 → 拒绝写入', () => {
    globalThis.__saveDialogResult = TMP_DIR
    expect(() => services.saveFile({ base64: 'AAAA' })).toThrow('目录')
  })

  test('对话框返回根路径 / 盘符 → 拒绝写入', () => {
    globalThis.__saveDialogResult = parse(process.cwd()).root
    expect(() => services.saveFile({ base64: 'AAAA' })).toThrow('根目录')
  })

  test('宿主异常返回相对路径 → 拒绝写入（防御性校验）', () => {
    globalThis.__saveDialogResult = 'relative/path.txt'
    expect(() => services.saveFile({ base64: 'AAAA' })).toThrow('绝对路径')
  })

  test('单次写入字节数超限 → 拒绝（超限串在解码前拦截）', () => {
    globalThis.__saveDialogResult = savedFile
    const big = 'A'.repeat(Math.ceil((32 * 1024 * 1024 * 4) / 3) + 5)
    expect(() => services.saveFile({ base64: big })).toThrow('超出单次保存上限')
  })

  test('fileName 仅作对话框文件名建议：路径成分被剥离', () => {
    globalThis.__saveDialogResult = ''
    services.saveFile({ base64: 'AAAA', fileName: '..\\..\\evil.txt' })
    expect(globalThis.__lastSaveDialogOpts.defaultPath).toBe('evil.txt')
  })
})

describe('preload historyWrite 兜底校验（审核建议整改 3：白名单 + 条数 / 长度上限）', () => {
  const rec = (input = 'a', output = 'b') => ({ input, output, ts: 1700000000000 })

  test('合法结构写入并回读一致', () => {
    expect(services.historyWrite({ version: 1, history: { hash: [rec()] } })).toBe(true)
    expect(services.historyRead().history.hash[0].input).toBe('a')
  })

  test('未知 toolId 拒绝（白名单外一票否决）', () => {
    expect(services.historyWrite({ version: 1, history: { 'unknown-tool': [rec()] } })).toBe(false)
  })

  test('version !== 1 拒绝', () => {
    expect(services.historyWrite({ version: 2, history: {} })).toBe(false)
  })

  test('单工具条数超限（>60）拒绝', () => {
    const list = Array.from({ length: 61 }, () => rec())
    expect(services.historyWrite({ version: 1, history: { hash: list } })).toBe(false)
  })

  test('input 超长（>5200 字符）拒绝', () => {
    expect(services.historyWrite({ version: 1, history: { hash: [rec('x'.repeat(5201))] } })).toBe(false)
  })

  test('output 超长（>500 字符）拒绝', () => {
    expect(services.historyWrite({ version: 1, history: { hash: [rec('a', 'y'.repeat(501))] } })).toBe(false)
  })

  test('记录含未知字段拒绝', () => {
    expect(services.historyWrite({ version: 1, history: { hash: [{ ...rec(), extra: 1 }] } })).toBe(false)
  })

  test('非字符串 input / 非有限 ts 拒绝', () => {
    expect(services.historyWrite({ version: 1, history: { hash: [{ input: 5, output: 'b', ts: 1 }] } })).toBe(false)
    expect(services.historyWrite({ version: 1, history: { hash: [{ input: 'a', output: 'b', ts: 'x' }] } })).toBe(false)
  })

  test('审查 M-4 回归：顶层附带未知字段拒绝', () => {
    expect(services.historyWrite({ version: 1, history: {}, blob: 'x'.repeat(1000) })).toBe(false)
  })

  test('审查 I-1 回归：getter 对象两次读取结果不同时，以落盘序列化结果为准拒绝', () => {
    let calls = 0
    const data = {
      version: 1,
      get history() {
        calls++
        // 第一次（结构校验）返回合法空结构，第二次（落盘序列化）返回超限数据
        return calls === 1
          ? {}
          : { hash: Array.from({ length: 2000 }, () => ({ input: 'x'.repeat(5000), output: 'y'.repeat(500), ts: 1 })) }
      },
    }
    expect(services.historyWrite(data)).toBe(false)
  })

  test('审查 M-5：整文件覆盖后无 .tmp 残留', () => {
    expect(services.historyWrite({ version: 1, history: { hash: [{ input: 'a', output: 'b', ts: 1 }] } })).toBe(true)
    expect(existsSync(join(TMP_DIR, 'history.json.tmp'))).toBe(false)
    expect(existsSync(join(TMP_DIR, 'history.json'))).toBe(true)
  })

  test('historyPath 返回历史文件绝对路径（界面展示数据位置用）', () => {
    const p = services.historyPath()
    expect(typeof p).toBe('string')
    expect(isAbsolute(p)).toBe(true)
    expect(p.endsWith('history.json')).toBe(true)
  })
})

describe('preload 文件哈希行为冒烟（R2.4 W14）', () => {
  const file = join(TMP_DIR, 'hash-smoke.txt')

  /** 轮询至终态（5s 超时守卫） */
  async function waitTerminal(jobId) {
    for (let i = 0; i < 100; i++) {
      const r = services.hashProgress(jobId)
      if (r.status !== 'running') return r
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error('hashProgress 轮询超时')
  }

  test('ALGOS 锁定：preload __algos ↔ FORMAT_ALGOS（去 crc32）三方一致', () => {
    expect(services.__algos).toEqual(FORMAT_ALGOS.filter((a) => a !== 'crc32'))
  })

  test('流式冒烟：临时文件 → done → 标准向量对拍（md5/sha256/crc32）', async () => {
    writeFileSync(file, 'abc')
    const { jobId } = services.hashFile({ filePath: file, algos: ['md5', 'sha256'], crc32: true })
    const r = await waitTerminal(jobId)
    expect(r.status).toBe('done')
    expect(r.algos.md5).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(r.algos.sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    const { crc32Init, crc32Update, crc32Finish } = await import('../src/utils/convert/fileHash.js')
    let reg = crc32Init()
    reg = crc32Update(reg, new TextEncoder().encode('abc'))
    expect(r.algos.crc32).toBe(crc32Finish(reg))
    expect(r.pct).toBe(100)
  })

  test('取消路径：启动后立即取消 → 轮询 missing（终态删除口径）', async () => {
    writeFileSync(`${file}.big`, 'x'.repeat(2 * 1024 * 1024))
    const { jobId } = services.hashFile({ filePath: `${file}.big`, algos: ['md5'] })
    expect(services.cancelHash(jobId)).toBe(true)
    const r = await waitTerminal(jobId)
    expect(['missing', 'canceled']).toContain(r.status) // 终态删除口径下轮询返回 missing
    expect(services.cancelHash(jobId)).toBe(false)
  })

  test('空算法抛「至少勾选一种算法」；不存在路径抛错', () => {
    expect(() => services.hashFile({ filePath: file, algos: [], crc32: false })).toThrow(/至少勾选一种算法/)
    expect(() => services.hashFile({ filePath: join(TMP_DIR, 'no-such-file.bin'), algos: ['md5'] })).toThrow()
  })
})
