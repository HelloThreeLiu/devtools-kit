/**
 * 假数据生成 · 车牌数据表（R3.1）
 * 省份简称（31，不含港澳台）+ 每省 3–8 个常见发牌机关字母（简化模拟）+
 * 序号字符集（去掉 I/O 的数字与字母）。序号组合规则为简化模拟，保证格式合法（spec §4）。
 */

/** 序号字符集：数字 + 去 I/O 的大写字母，34 个 */
export const PLATE_SERIAL_CHARS = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'

/** [简称, 发牌机关字母串] */
export const PROVINCE_PLATES = [
  ['京', 'ABCDE'], ['津', 'ABCDE'], ['沪', 'ABCDEF'], ['渝', 'ABCDE'],
  ['冀', 'ABCDEFG'], ['晋', 'ABCDEF'], ['辽', 'ABCDEF'], ['吉', 'ABCDE'],
  ['黑', 'ABCDEFG'], ['苏', 'ABCDEFGH'], ['浙', 'ABCDEFG'], ['皖', 'ABCDEFG'],
  ['闽', 'ABCDEF'], ['赣', 'ABCDEFG'], ['鲁', 'ABCDEFGH'], ['豫', 'ABCDEFG'],
  ['鄂', 'ABCDEFGH'], ['湘', 'ABCDEFG'], ['粤', 'ABCDEFGH'], ['桂', 'ABCDEFG'],
  ['琼', 'ABCDE'], ['川', 'ABCDEFGH'], ['贵', 'ABCDEFG'], ['云', 'ABCDEFG'],
  ['陕', 'ABCDEFG'], ['甘', 'ABCDEF'], ['青', 'ABCDE'], ['蒙', 'ABCDEFG'],
  ['藏', 'ABCDE'], ['宁', 'ABCDE'], ['新', 'ABCDEFGH'],
]
