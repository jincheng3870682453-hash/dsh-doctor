/**
 * profile 层静态审计：只读地解析 cordis.patch.yml，回答三类问题——
 *   1. 哪些条目指向的包在本机根本不存在（启动审计必然失败，宿主直接 exit 1）；
 *   2. 哪些本地 provider 把推理档位映射到模板不支持的值（每轮 400）；
 *   3. 条目、provider、默认模型各是什么形态（供上层判断配置是否被覆写）。
 *
 * 这里不碰文件系统、不写任何东西：全部是纯函数，方便单测，也便于在 CLI / EXE
 * 与插件之间复用同一套判据。不引入 YAML 依赖——patch 层是 DSH 自己的子集 YAML，
 * 按缩进解析足够，遇到看不懂的写法宁可少报也不误报。
 */

/** 顶层条目：只有缩进 0 的 "- id:" 才是条目；"- insert:" 里的嵌套 id 不算。 */
const ENTRY_ID = /^- id:\s*(.+?)\s*$/
const KEY_VALUE = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/

function splitLines(text) {
	return String(text === undefined || text === null ? '' : text).split(/\r?\n/)
}

function indentOf(line) {
	let n = 0
	while (n < line.length && line[n] === ' ') n++
	return n
}

/** 空行与整行注释不算内容；行尾注释不动（URL 里可能有 #）。 */
function isBlank(line) {
	const trimmed = line.trim()
	return trimmed === '' || trimmed.startsWith('#')
}

function unquote(value) {
	const v = String(value === undefined || value === null ? '' : value).trim()
	if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) return v.slice(1, -1)
	return v
}

/**
 * 从 from 开始、到 to 结束的同一层块（缩进 >= indent）。
 * 跳过空行与注释，遇到缩进变浅的行停。
 */
function blockEnd(lines, from, to, indent) {
	let end = from
	while (end < to) {
		const line = lines[end]
		if (isBlank(line)) { end += 1; continue }
		if (indentOf(line) < indent) break
		end += 1
	}
	return end
}

/** 顶层条目块：[{ id, name, disabled, startLine, endLine, fields }] */
export function parsePatchEntries(text) {
	const lines = splitLines(text)
	const starts = []
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]
		if (indentOf(line) !== 0 || isBlank(line)) continue
		const matched = ENTRY_ID.exec(line.trim())
		if (matched === null) continue
		starts.push({ index: i, id: unquote(matched[1]) })
	}
	const entries = []
	for (let s = 0; s < starts.length; s++) {
		const start = starts[s]
		const end = s + 1 < starts.length ? starts[s + 1].index : lines.length
		const entry = { id: start.id, name: '', disabled: null, startLine: start.index, endLine: end, fields: {} }
		for (let i = start.index + 1; i < end; i++) {
			const line = lines[i]
			if (isBlank(line) || indentOf(line) !== 2) continue
			const matched = KEY_VALUE.exec(line.trim())
			if (matched === null) continue
			const key = matched[1]
			const value = unquote(matched[2])
			entry.fields[key] = { value, line: i }
			if (key === 'name') entry.name = value
			if (key === 'disabled') entry.disabled = /^true$/i.test(value)
		}
		entries.push(entry)
	}
	return entries
}

/** 条目是否处于启用状态：没有 disabled 字段的算启用。 */
export function isEntryActive(entry) {
	return entry.disabled !== true
}

/**
 * provider 列表：[{ provider, baseURL, api, models: [{ id, efforts: { key: value } }] }]
 * 缩进全部按 providers 关键字的实际位置推导，不写死层级。
 */
export function parseProviders(text) {
	const lines = splitLines(text)
	const providers = []
	const entries = parsePatchEntries(text)
	for (const entry of entries) {
		const from = entry.startLine + 1
		const to = entry.endLine
		let configIndex = -1
		let configIndent = 0
		for (let i = from; i < to; i++) {
			if (isBlank(lines[i])) continue
			if (indentOf(lines[i]) !== 2) continue
			if (lines[i].trim() !== 'config:') continue
			configIndex = i
			configIndent = indentOf(lines[i])
			break
		}
		if (configIndex < 0) continue
		let providersIndex = -1
		for (let i = configIndex + 1; i < to; i++) {
			if (isBlank(lines[i])) continue
			if (lines[i].trim() !== 'providers:') continue
			providersIndex = i
			break
		}
		if (providersIndex < 0) continue
		const pIndent = indentOf(lines[providersIndex])
		const providersEnd = blockEnd(lines, providersIndex + 1, to, pIndent + 1)
		let cursor = providersIndex + 1
		while (cursor < providersEnd) {
			const line = lines[cursor]
			if (isBlank(line)) { cursor += 1; continue }
			if (indentOf(line) !== pIndent + 2) { cursor += 1; continue }
			const matched = /^([^:#]+?):\s*(.*)$/.exec(line.trim())
			if (matched === null) { cursor += 1; continue }
			const providerName = unquote(matched[1].trim())
			const providerEnd = blockEnd(lines, cursor + 1, providersEnd, pIndent + 3)
			const provider = { provider: providerName, baseURL: '', api: '', models: [] }
			for (let i = cursor + 1; i < providerEnd; i++) {
				if (isBlank(lines[i]) || indentOf(lines[i]) !== pIndent + 4) continue
				const field = KEY_VALUE.exec(lines[i].trim())
				if (field === null) continue
				if (field[1] === 'baseURL') provider.baseURL = unquote(field[2])
				if (field[1] === 'api') provider.api = unquote(field[2])
				if (field[1] === 'models') provider.models = parseModels(lines, i + 1, providerEnd, pIndent + 4)
			}
			providers.push(provider)
			cursor = providerEnd
		}
	}
	return providers
}

function parseModels(lines, from, to, modelsIndent) {
	const models = []
	const modelsEnd = blockEnd(lines, from, to, modelsIndent + 1)
	let cursor = from
	while (cursor < modelsEnd) {
		const line = lines[cursor]
		if (isBlank(line)) { cursor += 1; continue }
		if (indentOf(line) !== modelsIndent + 2) { cursor += 1; continue }
		const matched = /^-\s+id:\s*(.+?)\s*$/.exec(line.trim())
		if (matched === null) { cursor += 1; continue }
		const model = { id: unquote(matched[1]), efforts: {}, effortLines: {} }
		const modelEnd = blockEnd(lines, cursor + 1, modelsEnd, modelsIndent + 2)
		for (let i = cursor + 1; i < modelEnd; i++) {
			if (isBlank(lines[i]) || indentOf(lines[i]) !== modelsIndent + 4) continue
			if (lines[i].trim() !== 'reasoningEfforts:') continue
			const effortIndent = indentOf(lines[i])
			const effortEnd = blockEnd(lines, i + 1, modelEnd, effortIndent + 1)
			for (let j = i + 1; j < effortEnd; j++) {
				if (isBlank(lines[j]) || indentOf(lines[j]) !== effortIndent + 2) continue
				const effort = KEY_VALUE.exec(lines[j].trim())
				if (effort === null) continue
				model.efforts[effort[1]] = unquote(effort[2])
				model.effortLines[effort[1]] = j
			}
			break
		}
		models.push(model)
		cursor = modelEnd
	}
	return models
}

/** 默认模型条目：{ provider, model, reasoningEffort, lines } */
export function parseAgentDefault(text) {
	const lines = splitLines(text)
	for (const entry of parsePatchEntries(text)) {
		if (entry.id !== 'agent-default-model') continue
		const result = { provider: '', model: '', reasoningEffort: '', lines: {} }
		const configIndex = entry.fields.config ? entry.fields.config.line : -1
		if (configIndex < 0) continue
		const configIndent = indentOf(lines[configIndex])
		const to = blockEnd(lines, configIndex + 1, entry.endLine, configIndent + 1)
		for (let i = configIndex + 1; i < to; i++) {
			if (isBlank(lines[i]) || indentOf(lines[i]) !== configIndent + 2) continue
			const matched = KEY_VALUE.exec(lines[i].trim())
			if (matched === null) continue
			if (matched[1] === 'provider') result.provider = unquote(matched[2])
			if (matched[1] === 'model') result.model = unquote(matched[2])
			if (matched[1] === 'reasoningEffort') { result.reasoningEffort = unquote(matched[2]); result.lines.reasoningEffort = i }
			result.lines[matched[1]] = i
		}
		return result
	}
	return null
}

/** loopback 自建端点：{ host, port }；不是本机端点就返回 null。 */
export function loopbackEndpoint(baseURL) {
	const value = String(baseURL === undefined || baseURL === null ? '' : baseURL).trim()
	const matched = /^https?:\/\/([^/:\s]+)(?::(\d+))?/i.exec(value)
	if (matched === null) return null
	const host = matched[1].toLowerCase()
	const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '0.0.0.0'
	if (!isLoopback) return null
	const port = matched[2] === undefined ? (value.toLowerCase().startsWith('https') ? 443 : 80) : Number(matched[2])
	if (!Number.isFinite(port) || port <= 0 || port > 65535) return null
	return { host, port }
}

/**
 * 把条目标记为 disabled：已有 disabled 字段就改值，没有就插一行。
 * 只动这一处，其它字节逐字保留。
 */
export function disableEntry(text, entryId) {
	const lines = splitLines(text)
	const entries = parsePatchEntries(text)
	const entry = entries.find(item => item.id === entryId)
	if (entry === undefined) return { ok: false, reason: '条目不存在：' + entryId }
	if (entry.disabled === true) return { ok: true, changed: false, text, reason: '条目本来就是 disabled' }
	if (entry.fields.disabled !== undefined) {
		const index = entry.fields.disabled.line
		const indent = ' '.repeat(indentOf(lines[index]))
		const next = lines.slice()
		next[index] = indent + 'disabled: true'
		return { ok: true, changed: true, text: next.join('\n'), line: index }
	}
	const next = lines.slice()
	next.splice(entry.startLine + 1, 0, '  disabled: true')
	return { ok: true, changed: true, text: next.join('\n'), line: entry.startLine + 1 }
}

/**
 * 改写某个 provider 的某个模型的推理档位映射：max: max -> max: xhigh
 * 只动命中的那一行，其它字节逐字保留。
 */
export function remapEffort(text, providerName, modelId, effortKey, newValue) {
	const lines = splitLines(text)
	for (const provider of parseProviders(text)) {
		if (provider.provider !== providerName) continue
		for (const model of provider.models) {
			if (model.id !== modelId) continue
			const index = model.effortLines[effortKey]
			if (index === undefined) return { ok: false, reason: '模型 ' + modelId + ' 没有 ' + effortKey + ' 档位' }
			const indent = ' '.repeat(indentOf(lines[index]))
			const next = lines.slice()
			next[index] = indent + effortKey + ': ' + newValue
			return { ok: true, changed: true, text: next.join('\n'), line: index }
		}
	}
	return { ok: false, reason: '找不到 provider ' + providerName + ' 的模型 ' + modelId }
}

/** 改写条目里的一个字段（目前只用于默认模型的 reasoningEffort）。 */
export function setEntryField(text, entryId, key, newValue) {
	const lines = splitLines(text)
	const entries = parsePatchEntries(text)
	const entry = entries.find(item => item.id === entryId)
	if (entry === undefined) return { ok: false, reason: '条目不存在：' + entryId }
	// 字段可能在条目顶层，也可能在 config 里面（默认模型的 reasoningEffort 就在 config 里）。
	const candidates = []
	if (entry.fields[key] !== undefined) candidates.push(entry.fields[key])
	const configField = entry.fields.config
	if (configField !== undefined) {
		const configIndent = indentOf(lines[configField.line])
		const to = blockEnd(lines, configField.line + 1, entry.endLine, configIndent + 1)
		for (let i = configField.line + 1; i < to; i++) {
			if (isBlank(lines[i]) || indentOf(lines[i]) !== configIndent + 2) continue
			const matched = KEY_VALUE.exec(lines[i].trim())
			if (matched === null) continue
			if (matched[1] === key) candidates.push({ value: unquote(matched[2]), line: i })
		}
	}
	if (candidates.length === 0) return { ok: false, reason: '条目 ' + entryId + ' 没有字段 ' + key }
	const field = candidates[0]
	const index = field.line
	const indent = ' '.repeat(indentOf(lines[index]))
	const next = lines.slice()
	next[index] = indent + key + ': ' + newValue
	return { ok: true, changed: true, text: next.join('\n'), line: index }
}
