/**
 * 工具注册表 —— 新增工具的唯一扩展点（技术设计 §5.1）
 * 步骤：1) 本文件注册  2) src/tools/<id>/index.vue 实现页面
 *       3) utils/convert/<id>.js 纯函数（可选）  4) public/plugin.json 增加 feature
 */
import TimestampTool from './timestamp/index.vue'
import Base64Tool from './base64/index.vue'
import Base32Tool from './base32/index.vue'
import FileB64Tool from './file-b64/index.vue'
import UrlCodecTool from './url-codec/index.vue'
import JsonTool from './json/index.vue'
import JwtTool from './jwt/index.vue'
import RadixTool from './radix/index.vue'
import UuidTool from './uuid/index.vue'
import DateCalcTool from './date-calc/index.vue'
import CronTool from './cron/index.vue'
import HashTool from './hash/index.vue'
import AesTool from './aes/index.vue'
import RsaTool from './rsa/index.vue'
import UnicodeTool from './unicode/index.vue'
import EncodingTool from './encoding/index.vue'
import CaseConvertTool from './case-convert/index.vue'
import TextStatTool from './text-stat/index.vue'
import QrcodeTool from './qrcode/index.vue'
import ColorTool from './color/index.vue'
import UnitConvertTool from './unit-convert/index.vue'
import MockDataTool from './mock-data/index.vue'
import AsciiTool from './ascii/index.vue'
import FileHashTool from './file-hash/index.vue'

/** 主入口 feature.code（指向主界面） */
export const MAIN_CODE = 'devtools-kit'

/** 工具分类（主界面页签） */
export const CATEGORIES = [
  { id: 'codec', name: '编解码' },
  { id: 'crypto', name: '加解密' },
  { id: 'datetime', name: '时间日期' },
  { id: 'text', name: '文本生成' },
  { id: 'design', name: '设计辅助' },
]

/**
 * @typedef {Object} ToolDef
 * @property {string} id          内部唯一 id（路由/数据库/历史使用）
 * @property {string} code        plugin.json feature.code（搜索直达入口）
 * @property {string} name        工具名称
 * @property {string} description 一句话描述（列表与详情展示）
 * @property {string} icon        图标名（src/icons.js）
 * @property {string} category    CATEGORIES 中的 id
 * @property {string} priority    'P0' | 'P1' | 'P2'
 * @property {string[]} cmds      plugin.json cmds（搜索直达关键词，≤ 5）
 * @property {string} keywords    主界面过滤的补充关键词（空格分隔）
 * @property {Object|null} component Vue 组件；null = 尚未实现
 */
export const tools = [
  {
    id: 'timestamp',
    code: 'timestamp',
    name: '时间戳转换',
    description: '秒 / 毫秒时间戳与日期时间双向转换',
    icon: 'clock',
    category: 'codec',
    priority: 'P0',
    cmds: ['时间戳', '时间戳转换', 'timestamp'],
    keywords: 'unix epoch 毫秒 日期转时间戳 now',
    component: TimestampTool,
  },
  {
    id: 'base64',
    code: 'base64',
    name: 'Base64 编解码',
    description: '文本与 Base64 双向转换，自动识别方向',
    icon: 'base64',
    category: 'codec',
    priority: 'P0',
    cmds: ['base64', 'Base64转码', 'base64编码'],
    keywords: 'encode decode 编码 解码 b64',
    component: Base64Tool,
  },
  {
    id: 'base32',
    code: 'base32',
    name: 'Base32 编解码',
    description: 'RFC 4648 Base32 编解码，UTF-8 安全',
    icon: 'base64',
    category: 'codec',
    priority: 'P1',
    cmds: ['base32', 'Base32转码', 'base32编码'],
    keywords: 'encode decode 编码 解码 rfc4648',
    component: Base32Tool,
  },
  {
    id: 'file-b64',
    code: 'file-b64',
    name: '图片/文件转 Base64',
    description: '图片与任意文件转 Base64 / Data URL，支持预览、复制图片与另存为',
    icon: 'image',
    category: 'codec',
    priority: 'P0',
    cmds: ['图片转Base64', '文件转Base64', 'base64图片', 'file2b64'],
    keywords: '图片 base64 data url 文件 预览 另存 复制图片',
    component: FileB64Tool,
  },
  {
    id: 'url-codec',
    code: 'url-codec',
    name: 'URL 编解码',
    description: 'URL 编解码与查询参数结构化解析',
    icon: 'link',
    category: 'codec',
    priority: 'P0',
    cmds: ['url编码', 'url解码', 'URL编解码'],
    keywords: 'uri encode decode 参数 转义',
    component: UrlCodecTool,
  },
  {
    id: 'json',
    code: 'json',
    name: 'JSON 格式化',
    description: '格式化、压缩、校验并定位语法错误',
    icon: 'json',
    category: 'codec',
    priority: 'P0',
    cmds: ['json', 'JSON格式化', 'json校验'],
    keywords: 'format 格式化 校验 压缩',
    component: JsonTool,
  },
  {
    id: 'jwt',
    code: 'jwt',
    name: 'JWT 解码',
    description: 'JWT header / payload 解码与声明解析（不验签）',
    icon: 'jwt',
    category: 'codec',
    priority: 'P1',
    cmds: ['JWT解码', 'jwt', 'JWT'],
    keywords: 'token 令牌 解析 过期 exp iat nbf bearer',
    component: JwtTool,
  },
  {
    id: 'radix',
    code: 'radix',
    name: '进制转换',
    description: '2 / 8 / 10 / 16 进制互转，大数安全',
    icon: 'radix',
    category: 'codec',
    priority: 'P0',
    cmds: ['进制转换', '进制', 'hex转十进制'],
    keywords: 'hex bin oct 二进制 八进制 十六进制 0x bigint',
    component: RadixTool,
  },
  {
    id: 'hash',
    code: 'hash',
    name: '哈希计算',
    description: 'MD5 / SHA-1 / SHA-256 / SHA-512',
    icon: 'hash',
    category: 'codec',
    priority: 'P1',
    cmds: ['哈希', 'hash', 'md5', 'sha'],
    keywords: 'md5 sha 摘要 digest',
    component: HashTool,
  },
  {
    id: 'aes',
    code: 'aes',
    name: 'AES 加解密',
    description: 'AES-CBC / GCM 对称加解密，密钥一键生成',
    icon: 'lock',
    category: 'crypto',
    priority: 'P1',
    cmds: ['AES加密', 'AES解密', 'AES', 'aes'],
    keywords: '对称加密 cbc gcm 加密 解密 密钥',
    component: AesTool,
  },
  {
    id: 'rsa',
    code: 'rsa',
    name: 'RSA 加解密',
    description: 'RSA 密钥对、加解密与签名验签',
    icon: 'key',
    category: 'crypto',
    priority: 'P1',
    cmds: ['RSA加密', 'RSA解密', 'RSA', 'rsa'],
    keywords: '非对称加密 公钥 私钥 签名 验签 pem',
    component: RsaTool,
  },
  {
    id: 'unicode',
    code: 'unicode',
    name: 'Unicode 转中文',
    description: '\\uXXXX 转义与中文互转',
    icon: 'globe',
    category: 'codec',
    priority: 'P1',
    cmds: ['unicode', 'unicode转中文'],
    keywords: '转义 实体 u4f60',
    component: UnicodeTool,
  },
  {
    id: 'encoding',
    code: 'encoding',
    name: '字符编码转换',
    description: 'GBK / UTF-8 / UTF-16 字节与文本互转，乱码复原',
    icon: 'languages',
    category: 'codec',
    priority: 'P1',
    cmds: ['编码转换', 'GBK', '乱码', 'encoding'],
    keywords: '字符集 utf16 乱码修复 字节 hex gbk编码 gbk解码',
    component: EncodingTool,
  },
  {
    id: 'date-calc',
    code: 'date-calc',
    name: '日期换算',
    description: '农历、星期、年内序数与日期差',
    icon: 'calendar',
    category: 'datetime',
    priority: 'P0',
    cmds: ['日期换算', '农历', '日期计算', 'datecalc'],
    keywords: '时间日期 农历 星期 天数差 lunar iso 周',
    component: DateCalcTool,
  },
  {
    id: 'cron',
    code: 'cron',
    name: 'Cron 解析',
    description: 'Cron / Quartz 表达式解析、中文描述与未来触发时间',
    icon: 'cron',
    category: 'datetime',
    priority: 'P1',
    cmds: ['cron', 'Cron解析', 'crontab', '定时任务'],
    keywords: '定时 调度 表达式 quartz 周期 计划任务 下次执行',
    component: CronTool,
  },
  {
    id: 'uuid',
    code: 'uuid',
    name: 'UUID / ULID 生成',
    description: 'UUID v4 / v7 与 ULID 批量生成，多种格式',
    icon: 'uuid',
    category: 'text',
    priority: 'P0',
    cmds: ['uuid', 'UUID生成', 'guid', 'ulid'],
    keywords: 'guid 标识 生成 v4 v7 ulid monotonic 递增',
    component: UuidTool,
  },
  {
    id: 'case-convert',
    code: 'case-convert',
    name: '命名风格转换',
    description: 'camel / snake / kebab 等五种命名互转',
    icon: 'case',
    category: 'text',
    priority: 'P1',
    cmds: ['命名转换', '驼峰转换'],
    keywords: 'camel snake kebab 大小写 constant',
    component: CaseConvertTool,
  },
  {
    id: 'text-stat',
    code: 'text-stat',
    name: '文本统计',
    description: '字数、行数、UTF-8 字节数统计',
    icon: 'text-stat',
    category: 'text',
    priority: 'P1',
    cmds: ['文本统计', '字数统计'],
    keywords: 'count 字数 行数 utf8',
    component: TextStatTool,
  },
  {
    id: 'qrcode',
    code: 'qrcode',
    name: '二维码生成',
    description: '文本转二维码，本地生成可复制',
    icon: 'qrcode',
    category: 'text',
    priority: 'P1',
    cmds: ['二维码', 'qrcode'],
    keywords: '扫码 扫码识别',
    component: QrcodeTool,
  },
  {
    id: 'color',
    code: 'color',
    name: '颜色格式转换',
    description: 'HEX / RGB / HSL 互转与预览',
    icon: 'color',
    category: 'design',
    priority: 'P1',
    cmds: ['颜色转换', 'color', '取色'],
    keywords: 'hex rgb hsl 取色 设计',
    component: ColorTool,
  },
  {
    id: 'unit-convert',
    code: 'unit-convert',
    name: '单位换算',
    description: '长度 / 面积 / 重量 / 温度 / 数据大小 / 网络速率 / 时间单位互转',
    icon: 'ruler',
    category: 'design',
    priority: 'P1',
    cmds: ['单位换算', '长度换算', '存储单位换算', '网速换算', 'unit-convert'],
    keywords: '字节 kb mb gb 数据大小 温度转换 时分秒 gib mib 公斤 千克 磅 英尺 英寸 英里 摄氏 华氏 带宽 网速 mbps 速率',
    component: UnitConvertTool,
  },
  {
    id: 'mock-data',
    code: 'mock-data',
    name: '假数据生成',
    description: '11 类测试数据批量生成：手机号 / 身份证 / 地址等，含用户档案组合',
    icon: 'dice',
    category: 'text',
    priority: 'P1',
    cmds: ['假数据', '测试数据', 'mock', 'mock数据', 'fake'],
    keywords: 'mock fake 测试数据 身份证 手机号',
    component: MockDataTool,
  },
  {
    id: 'ascii',
    code: 'ascii',
    name: 'ASCII 码表',
    description: '字符 ↔ 码点双向对照，0–127 全表查询，控制字符助记',
    icon: 'ascii',
    category: 'text',
    priority: 'P1',
    cmds: ['ascii', 'ASCII码表', '码表', 'ASCII对照', 'ASCII表'],
    keywords: 'ascii 码表 对照 码点 控制字符',
    component: AsciiTool,
  },
  {
    id: 'file-hash',
    code: 'file-hash',
    name: '文件哈希',
    description: '文件 MD5 / SHA / CRC32 流式计算，支持大文件与多选',
    icon: 'file-hash',
    category: 'codec',
    priority: 'P1',
    cmds: ['文件哈希', '文件校验', '文件MD5', '校验', 'filehash'],
    keywords: '文件哈希 校验 md5 sha crc32 大文件',
    component: FileHashTool,
  },
]

export const toolById = Object.fromEntries(tools.map((t) => [t.id, t]))
export const toolByCode = Object.fromEntries(tools.map((t) => [t.code, t]))
