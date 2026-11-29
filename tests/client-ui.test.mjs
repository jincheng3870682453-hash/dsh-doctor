// 面板客户端（plugin/lib/client.js）的静态与结构检查：字典成对、文案键存在、
// 只用主题 token、不 import 宿主 Client 包、不写死颜色。
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(root, 'plugin', 'lib', 'client.js'), 'utf8')

// ── 1) 不 import 宿主 Client 包（只能 require('react')）──
for (const match of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
	assert.equal(match[1], 'react', 'client.js 只能 require("react")，实际出现了：' + match[1])
}
assert.equal(/from\s+['"]@deepseek-ai\//.test(source), false, 'client.js 不能 import 宿主包')

// ── 2) 取出 CSS，检查类名前缀与颜色 token ──
const cssMatch = source.match(/const CSS = `([\s\S]*?)`\n/)
assert.ok(cssMatch !== null, '找不到 CSS 模板字符串')
const css = cssMatch[1]
for (const match of css.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)) {
	assert.ok(match[1].startsWith('dshdr-'), 'CSS 类名必须用 dshdr- 前缀：.' + match[1])
}
assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'CSS 不能写死十六进制颜色')
assert.equal(/\brgba?\(|\bhsla?\(/.test(css), false, 'CSS 不能写死 rgb/hsl 颜色')
const allowedVars = new Set(['--dsh-scrollbar-thumb', '--dsh-scrollbar-thumb-hover'])
for (const match of css.matchAll(/var\((--[a-zA-Z0-9-]+)/g)) {
	const name = match[1]
	if (allowedVars.has(name)) continue
	assert.ok(name.startsWith('--dsw-'), 'CSS 变量必须来自宿主主题 token：' + name)
}
// color 声明里只允许 token / color-mix / 关键字
for (const match of css.matchAll(/(?:^|[;{])\s*(?:background|color|border-color)\s*:\s*([^;}]+)/g)) {
	const value = match[1]
	assert.equal(/#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(/.test(value), false, '颜色声明里出现写死颜色：' + value)
}

// ── 2b) CSS 结构：大括号配平、:hover 全部在 @media (hover:hover) 里 ──
let depth = 0
let negative = 0
for (const char of css) {
	if (char === '{') depth += 1
	else if (char === '}') { depth -= 1; if (depth < 0) negative += 1 }
}
assert.equal(negative, 0, 'CSS 出现多余的右大括号')
assert.equal(depth, 0, 'CSS 大括号没有配平')
const mediaStart = css.indexOf('@media (hover:hover)')
assert.ok(mediaStart >= 0, '缺少 @media (hover:hover) 块')
let mediaEnd = -1
let mediaDepth = 0
for (let index = mediaStart; index < css.length; index += 1) {
	if (css[index] === '{') mediaDepth += 1
	else if (css[index] === '}') { mediaDepth -= 1; if (mediaDepth === 0) { mediaEnd = index; break } }
}
assert.ok(mediaEnd > mediaStart, '@media (hover:hover) 块没有闭合')
const hoverPositions = []
for (let index = 0; index < css.length; index += 1) {
	if (css.startsWith(':hover', index)) hoverPositions.push(index)
}
assert.ok(hoverPositions.length >= 6, 'hover 规则数量异常：' + hoverPositions.length)
for (const position of hoverPositions) {
	assert.ok(position > mediaStart && position < mediaEnd, 'hover 规则必须放在 @media (hover:hover) 里：偏移 ' + position)
}
// ── 3) 执行 factory，拿到模块导出（React 用最小桩）──
let registered = null
globalThis.window = {
	__ModuleLoader__: {
		load(spec) { registered = spec },
	},
	addEventListener() {},
	removeEventListener() {},
	dispatchEvent() {},
	localStorage: { getItem: () => null, setItem() {} },
}
const ReactStub = {
	createElement: () => null,
	useState: (value) => [value, () => {}],
	useEffect: () => {},
	useMemo: (factory) => factory(),
	useCallback: (fn) => fn,
	Component: class Component {
		constructor(props) { this.props = props }
	},
}
const requireStub = (name) => {
	if (name === 'react') return ReactStub
	throw new Error('unexpected require: ' + name)
}
eval(source)
assert.ok(registered !== null, 'client.js 没有调用 __ModuleLoader__.load')
assert.equal(registered.id, 'dsh-doctor-plugin', 'loader id 必须等于包名')
const exportsObject = registered.factory(requireStub)
assert.equal(typeof exportsObject.apply, 'function', '缺少 apply 导出')
assert.equal(typeof exportsObject.__Panel, 'function', '缺少 __Panel 导出')
assert.equal(typeof exportsObject.__SidebarIcon, 'function', '缺少 __SidebarIcon 导出')
assert.deepEqual(exportsObject.inject, ['slots', 'locale'], 'inject 必须声明 slots 与 locale')

// ── 4) 字典：zh/en 键完全一致，且都是非空字符串 ──
const { zh, en } = exportsObject.__dictionaries
const zhKeys = Object.keys(zh).sort()
const enKeys = Object.keys(en).sort()
assert.deepEqual(enKeys, zhKeys, 'zh / en 字典键必须一致')
for (const key of zhKeys) {
	assert.equal(typeof zh[key], 'string', 'zh.' + key + ' 不是字符串')
	assert.ok(zh[key].length > 0, 'zh.' + key + ' 是空字符串')
	assert.equal(typeof en[key], 'string', 'en.' + key + ' 不是字符串')
	assert.ok(en[key].length > 0, 'en.' + key + ' 是空字符串')
}

// ── 5) 代码里 t('key') 与修复 id 映射引用的键都必须存在 ──
const referenced = new Set()
for (const match of source.matchAll(/\bt\(\s*'([a-zA-Z][a-zA-Z0-9]*)'/g)) referenced.add(match[1])
for (const key of Object.values(exportsObject.__fixLabelKeys)) referenced.add(key)
for (const key of referenced) assert.ok(zh[key] !== undefined, '文案键没有进字典：' + key)
assert.ok(referenced.size >= 40, '文案键数量过少，可能提取失败：' + referenced.size)

// ── 6) 历史记录默认折叠（用户报过"修复录叠很长"）：初值必须是 false ──
assert.match(source, /history: prefs\.history === true/, '修复录初值必须默认折叠')
assert.match(source, /localStorage/, '折叠状态应持久化')
assert.match(source, /aria-expanded/, '折叠区块必须有 aria-expanded')

console.log('client UI OK (' + zhKeys.length + ' 条文案 · ' + css.length + ' 字节 CSS · ' + referenced.size + ' 处文案键)')
