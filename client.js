/**
 * Browser half of dsh-pet-look: one Settings section that owns the peek
 * options. All persistence lives in the Host plugin's own JSON file; this
 * module only reads and writes through its small HTTP surface, then lets
 * dsh-pet speak through its normal bubble path.
 */
window.__ModuleLoader__.load({
  id: 'dsh-pet-look',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-pet-look'

    const zh = {
      nav: '桌宠偷看',
      title: '桌宠偷看',
      intro: '每隔一段时间看一眼当前活动窗口所在屏幕，让 dsh-pet 用它的口吻评论一句。想马上看一次，除了下面那个按钮，也可以右键桌宠 →「更多」→「看看我在干嘛」。',
      enabledLabel: '自动偷看',
      enabledHint: '关掉后定时器不再截图，也不会打扰桌宠。',
      petLabel: '哪只宠物',
      petHint: '评论由这一只来说。列表读的是 dsh-pet 里现有的宠物 id。',
      petEmpty: '没读到宠物列表——确认 dsh-pet 已安装并在 DSH 里启用，然后刷新页面。',
      petMissing: '（不在列表里）',
      windowsOnly: '这个功能目前只支持 Windows：抓屏依赖系统自带的 PowerShell 与 System.Drawing，其他平台上没有等价实现。',
      intervalLabel: '间隔（分钟）',
      intervalHint: '到点后截一张当前活动窗口所在屏幕的图。最小 1 分钟。',
      screenshotLabel: '什么时候发截图',
      screenshotHint: '发图最贵。默认只有你手动点「立即看一次」或右键菜单时才带图；定时轮次只发应用名和窗口标题。',
      captureNever: '从不发图（最省）',
      captureManual: '只在手动触发时发（推荐）',
      captureAlways: '每次都发',
      hoursLabel: '活跃时段',
      hoursHint: '自动评论只在两个整点之间发生，可跨夜（如 22 到 6）。两端相同视为全天。手动触发不受限。',
      dailyLimitLabel: '每日上限',
      dailyLimitHint: '自动评论一天最多几次，0 表示不限。手动触发不计数。',
      skipUnchangedLabel: '同窗口不重复',
      skipUnchangedHint: '前台应用和窗口标题都没变就跳过这一轮，连模型都不调。超过冷却时间会再开口一次。',
      triggerRuleLabel: '触发逻辑',
      triggerRuleHint: '「有变化才说话」在同应用同标题时会跳过整轮，连模型都不调；「到点就说」不看窗口变没变，更费。',
      triggerChange: '时间到 + 内容有变化（省）',
      triggerTime: '时间到就说（不看变化）',
      callModeLabel: '调用方式',
      callModeHint: '极简：本插件直接调模型再投喂气泡，不带对话历史、表情包清单和动作清单，单次省几百到上千 token。对话：走 dsh-pet 的 /chat，有上下文和表情包，但每次更贵。',
      callModeMinimal: '极简调用（推荐，最省）',
      callModeChat: '走桌宠对话（有上下文）',
      capOk: '极简通道可用。',
      capNoLlm: '当前宿主拿不到模型服务，会自动回落到对话方式。',
      capNoImage: '截图无法交给附件服务，带图的轮次会自动走对话方式。',
      personaLabel: '桌宠人设（极简调用用）',
      personaHint: '只作为极简通道的 system 提示，替代 dsh-pet 的对话人设。',
      minimalLabel: '极简提示词',
      minimalHint: '可用占位符：{app} 应用名、{title} 窗口标题、{time} 时间。越短越省。',
      historyLabel: '带上几条历史',
      historyHint: '回放最近几次「看了什么、说了什么」，让评论能接上前文。0 = 不带（最省）；每条多花几十 token。',
      cooldownLabel: '冷却（分钟）',
      cooldownHint: '同一个窗口最多隔这么久再评论一次。',
      todayLabel: '今日自动评论',
      todayUnit: '次',
      promptLabel: '交给宠物的话（对话方式用）',
      promptHint: '可用占位符：{app} 应用名、{title} 窗口标题、{time} 当前时间。',
      promptPlaceholder: '（你偷偷瞄了一眼我的屏幕……）请用一句话评论我正在干什么。',
      skipLabel: '跳过的应用',
      skipHint: '前台是这些进程时直接跳过，用英文逗号分隔，不区分大小写。',
      rememberLabel: '把偷看记进对话',
      rememberHint: '开着会留在桌宠的对话记忆里；默认看完就删，聊天面板保持干净。',
      archiveToggle: '保存到本地',
      archiveHint: '把每次偷看写进本机文件，除模型调用外不会额外上传。',
      archiveComment: '评论正文',
      archiveContext: '应用名与窗口标题',
      archiveShot: '截图文件',
      archiveShotHint: '截图会占磁盘：10 分钟一次、保留 14 天大约 100 MB。',
      retention: '保留天数',
      retentionHint: '超过天数的记录会在下一轮自动清掉，最多保留 2000 条。',
      openFolder: '打开文件夹',
      recent: '最近保存',
      recentEmpty: '还没有本地记录。',
      archiveFailed: '本地记录操作失败',
      viewShot: '看截图',
      save: '保存',
      saving: '保存中…',
      saved: '已保存，下一轮生效。',
      run: '立即看一次',
      running: '正在看…',
      said: '它说：',
      loading: '正在读取配置…',
      loadError: '读取配置失败',
      saveError: '保存失败',
      runError: '这一轮没看成',
      notFound: '没找到配置接口，确认插件已启用并刷新页面。',
      unsupported: '这个功能目前只支持 Windows 桌面。',
    }

    const en = {
      nav: 'Pet peek',
      title: 'Pet peek',
      intro: 'Every so often, let dsh-pet look at the active screen and comment on what you are doing. To peek right now, use the button below or right-click the pet → "更多" → "看看我在干嘛".',
      enabledLabel: 'Peek automatically',
      enabledHint: 'When off, no screenshots are taken and the pet stays undisturbed.',
      petLabel: 'Which pet',
      petHint: 'This pet does the commenting. The list shows the pet ids that dsh-pet currently has.',
      petEmpty: 'Could not read the pet list - check that dsh-pet is installed and enabled, then refresh.',
      petMissing: '(not in the list)',
      windowsOnly: 'This feature currently requires Windows: capture relies on the built-in PowerShell and System.Drawing, which have no equivalent here.',
      intervalLabel: 'Interval (minutes)',
      intervalHint: 'Takes one screenshot of the active window monitor each round. Minimum 1 minute.',
      screenshotLabel: 'When to send screenshots',
      screenshotHint: 'Images are the expensive part. By default only a manual peek sends one; scheduled rounds send just the app name and window title.',
      captureNever: 'Never (cheapest)',
      captureManual: 'Only on manual peek (recommended)',
      captureAlways: 'Every round',
      hoursLabel: 'Active hours',
      hoursHint: 'Scheduled comments only happen between these whole hours, and may wrap past midnight (e.g. 22 to 6). Same value at both ends means all day. Manual peeks ignore it.',
      dailyLimitLabel: 'Daily limit',
      dailyLimitHint: 'Max scheduled comments per day. 0 means unlimited. Manual peeks are not counted.',
      skipUnchangedLabel: 'Skip same window',
      skipUnchangedHint: 'If the foreground app and window title have not changed, skip the round without calling the model. It speaks again after the cooldown.',
      triggerRuleLabel: 'Trigger rule',
      triggerRuleHint: '"Only when it changes" skips the whole round when app and title are unchanged, without calling the model. "On every tick" ignores changes and costs more.',
      triggerChange: 'On schedule + content changed (cheaper)',
      triggerTime: 'On every tick',
      callModeLabel: 'Call mode',
      callModeHint: 'Minimal: this plugin calls the model itself and feeds the bubble, without chat history, meme list or action list - a few hundred to over a thousand tokens cheaper per round. Chat: goes through dsh-pet /chat with context and memes, but costs more every time.',
      callModeMinimal: 'Minimal call (recommended, cheapest)',
      callModeChat: 'Through pet chat (with context)',
      capOk: 'Minimal channel is available.',
      capNoLlm: 'The host does not expose a model service here; it will fall back to chat.',
      capNoImage: 'Screenshots cannot reach the attachment service, so rounds with images fall back to chat.',
      personaLabel: 'Pet persona (minimal call)',
      personaHint: 'Used as the system prompt of the minimal channel only, replacing the dsh-pet chat persona.',
      minimalLabel: 'Minimal prompt',
      minimalHint: 'Placeholders: {app}, {title}, {time}. Shorter is cheaper.',
      historyLabel: 'Recent history',
      historyHint: 'Replays the last few "what it saw / what it said" pairs so comments can follow on. 0 = none (cheapest); each round costs a few dozen more tokens.',
      cooldownLabel: 'Cooldown (minutes)',
      cooldownHint: 'How long before the same window can be commented on again.',
      todayLabel: 'Scheduled comments today',
      todayUnit: '',
      promptLabel: 'What to tell the pet (chat mode)',
      promptHint: 'Placeholders: {app}, {title}, {time}.',
      promptPlaceholder: '(You peeked at my screen...) Comment on what I am doing in one line.',
      skipLabel: 'Skipped apps',
      skipHint: 'Skip when one of these processes is in front. Comma separated, case-insensitive.',
      rememberLabel: 'Remember peeks',
      rememberHint: 'Keeps each peek in the pet chat memory. Off by default so the chat stays clean.',
      archiveToggle: 'Save locally',
      archiveHint: 'Writes each peek to a local file. Nothing extra leaves the machine.',
      archiveComment: 'Comment text',
      archiveContext: 'App name and window title',
      archiveShot: 'Screenshot file',
      archiveShotHint: 'Screenshots use disk: about 100 MB for 14 days at a 10-minute interval.',
      retention: 'Keep for days',
      retentionHint: 'Older records are pruned on the next round; at most 2000 records are kept.',
      openFolder: 'Open folder',
      recent: 'Recent saves',
      recentEmpty: 'No local records yet.',
      archiveFailed: 'Local archive operation failed',
      viewShot: 'View screenshot',
      save: 'Save',
      saving: 'Saving...',
      saved: 'Saved. Applies to the next round.',
      run: 'Peek now',
      running: 'Looking...',
      said: 'It says: ',
      loading: 'Loading settings...',
      loadError: 'Could not load settings',
      saveError: 'Could not save',
      runError: 'This peek failed',
      notFound: 'Settings endpoint is missing. Check that the plugin is enabled and refresh.',
      unsupported: 'This feature currently requires Windows.',
    }

    const isWindows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '')

    async function api(path, init) {
      const url = new URL('dsh-pet-look/' + path, document.baseURI).toString()
      const response = await fetch(url, init)
      const body = await response.json().catch(() => null)
      if (!body || typeof body !== 'object') throw new Error('HTTP ' + response.status)
      return body
    }

    const colors = {
      label: 'var(--dsw-alias-label-primary, inherit)',
      secondary: 'var(--dsw-alias-label-secondary, #6b7280)',
      border: 'var(--dsw-alias-border-l2, rgba(127,127,127,.28))',
      cardBorder: 'var(--dsw-alias-border-l1, rgba(127,127,127,.22))',
      card: 'var(--dsw-alias-bg-l1, transparent)',
      accent: 'var(--dsw-alias-state-business-primary, #4176e6)',
      accentInk: 'var(--dsw-alias-label-on-color, #ffffff)',
      track: 'var(--dsw-alias-bg-l3, rgba(127,127,127,.35))',
    }

    const cardStyle = {
      border: '1px solid ' + colors.cardBorder,
      borderRadius: 12,
      padding: '14px 16px',
      marginBottom: 12,
      background: colors.card,
    }
    const inputStyle = {
      width: '100%',
      boxSizing: 'border-box',
      padding: '7px 9px',
      borderRadius: 8,
      border: '1px solid ' + colors.border,
      background: 'transparent',
      color: 'inherit',
      fontSize: 13,
      fontFamily: 'inherit',
      outline: 'none',
    }
    const labelStyle = { fontSize: 13, fontWeight: 600, color: colors.label }
    const hintStyle = { fontSize: 12, lineHeight: 1.5, color: colors.secondary, marginTop: 4 }

    function Switch(props) {
      return h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': props.checked,
          'aria-label': props.label,
          onClick: () => props.onChange(!props.checked),
          style: {
            width: 40,
            height: 22,
            flex: '0 0 auto',
            padding: 0,
            border: 0,
            borderRadius: 11,
            cursor: 'pointer',
            position: 'relative',
            background: props.checked ? colors.accent : colors.track,
            transition: 'background .15s ease',
          },
        },
        h('span', {
          style: {
            position: 'absolute',
            top: 2,
            left: props.checked ? 20 : 2,
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: colors.accentInk,
            transition: 'left .15s ease',
          },
        }),
      )
    }

    function Check(props) {
      return h(
        'label',
        { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13, color: colors.label, cursor: 'pointer' } },
        h('input', {
          type: 'checkbox',
          checked: props.checked,
          disabled: props.disabled === true,
          onChange: (event) => props.onChange(event.target.checked),
        }),
        props.label,
      )
    }

    function Row(props) {
      return h(
        'div',
        { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 } },
        h(
          'div',
          { style: { minWidth: 0 } },
          h('div', { style: labelStyle }, props.label),
          props.hint ? h('div', { style: hintStyle }, props.hint) : null,
        ),
        h('div', { style: { flex: '0 0 auto' } }, props.children),
      )
    }

    function ArchiveRow(props) {
      const record = props.record || {}
      const when = Number(record.at) ? new Date(record.at).toLocaleString() : ''
      const imageUrl = record.image
        ? new URL('dsh-pet-look/archive/image?name=' + encodeURIComponent(record.image), document.baseURI).toString()
        : ''
      return h(
        'div',
        { style: { padding: '8px 0', borderTop: '1px solid ' + colors.cardBorder, fontSize: 12 } },
        h('div', { style: { color: colors.secondary } }, [when, record.app].filter(Boolean).join(' · ')),
        record.title
          ? h('div', {
              style: {
                color: colors.secondary,
                marginTop: 2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
            }, record.title)
          : null,
        record.text ? h('div', { style: { marginTop: 3, lineHeight: 1.5, color: colors.label } }, record.text) : null,
        imageUrl
          ? h('a', {
              href: imageUrl,
              target: '_blank',
              rel: 'noreferrer',
              style: { color: colors.accent, textDecoration: 'none' },
            }, props.t('viewShot'))
          : null,
      )
    }

    function Section(props) {
      const t = props.t || ((key) => zh[key] || key)
      const [form, setForm] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [saving, setSaving] = React.useState(false)
      const [running, setRunning] = React.useState(false)
      const [message, setMessage] = React.useState('')
      const [archive, setArchive] = React.useState({ entries: [], dir: '' })
      const [pets, setPets] = React.useState([])
      const [petsHint, setPetsHint] = React.useState('')
      const [todayCount, setTodayCount] = React.useState(0)
      // 能力探测结果来自宿主 /status：llm = 能否自己调模型，attachment = 能否把截图交给附件服务
      const [caps, setCaps] = React.useState({ llm: true, attachment: true })

      const refreshStatus = React.useCallback(async () => {
        try {
          const body = await api('status')
          if (!body.ok) return
          setTodayCount(Number(body.today) || 0)
          if (body.capabilities && typeof body.capabilities === 'object') {
            setCaps({ llm: body.capabilities.llm === true, attachment: body.capabilities.attachment === true })
          }
        } catch {
          // 用量只是参考信息，读不到就不显示
        }
      }, [])

      React.useEffect(() => {
        void refreshStatus()
      }, [refreshStatus])

      // 宠物列表单独拉：它可能因为 dsh-pet 没装/没起而失败，但不该拖累整个设置页打不开。
      React.useEffect(() => {
        let alive = true
        void (async () => {
          try {
            const body = await api('pets')
            if (!alive) return
            if (body.ok) {
              setPets(Array.isArray(body.pets) ? body.pets : [])
              setPetsHint('')
            } else {
              setPets([])
              setPetsHint(body.message || t('petEmpty'))
            }
          } catch {
            if (!alive) return
            setPets([])
            setPetsHint(t('petEmpty'))
          }
        })()
        return () => {
          alive = false
        }
      }, [])

      const refreshArchive = React.useCallback(async () => {
        try {
          const body = await api('archive?limit=8')
          if (body.ok) setArchive({ entries: Array.isArray(body.entries) ? body.entries : [], dir: String(body.dir || '') })
        } catch {
          // The archive is auxiliary; a failed read never blocks the form.
        }
      }, [])

      React.useEffect(() => {
        void refreshArchive()
      }, [refreshArchive])

      React.useEffect(() => {
        let alive = true
        void (async () => {
          try {
            const body = await api('config')
            if (!alive) return
            if (body.ok && body.config) {
              setForm(body.config)
              setLoading(false)
            } else {
              setMessage(body.message || t('loadError'))
              setLoading(false)
            }
          } catch (error) {
            if (!alive) return
            setMessage(t('notFound') + ' (' + String((error && error.message) || error) + ')')
            setLoading(false)
          }
        })()
        return () => {
          alive = false
        }
      }, [])

      // 非 Windows 直接给结论，不留一个点了必然失败的按钮
      if (!isWindows) {
        return h(
          'div',
          { style: { maxWidth: 720, paddingBottom: 24 } },
          h('h2', { style: { margin: '0 0 6px', fontSize: 18, fontWeight: 600, color: colors.label } }, t('title')),
          h('p', { style: { margin: 0, fontSize: 13, lineHeight: 1.6, color: colors.secondary } }, t('windowsOnly')),
        )
      }

      if (loading) return h('div', { style: { padding: 24, color: colors.secondary, fontSize: 13 } }, t('loading'))
      if (!form) return h('div', { style: { padding: 24, color: colors.secondary, fontSize: 13 } }, message || t('loadError'))

      const update = (patch) => setForm(Object.assign({}, form, patch))

      const save = async () => {
        setSaving(true)
        setMessage('')
        try {
          const body = await api('config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ config: form }),
          })
          if (body.ok) {
            setForm(body.config)
            setMessage(t('saved'))
            void refreshArchive()
          } else {
            setMessage((body.message || t('saveError')) + '')
          }
        } catch (error) {
          setMessage(t('saveError') + ': ' + String((error && error.message) || error))
        } finally {
          setSaving(false)
        }
      }

      const run = async () => {
        setRunning(true)
        setMessage(t('running'))
        try {
          const body = await api('run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
          setMessage(body.ok ? t('said') + body.text : body.message || t('runError'))
          if (body.ok) void refreshArchive()
          void refreshStatus()
        } catch (error) {
          setMessage(t('runError') + ': ' + String((error && error.message) || error))
        } finally {
          setRunning(false)
        }
      }

      const openFolder = async () => {
        setMessage('')
        try {
          const body = await api('archive/open', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          })
          if (!body.ok) setMessage(body.message || t('archiveFailed'))
        } catch (error) {
          setMessage(t('archiveFailed') + ': ' + String((error && error.message) || error))
        }
      }

      const primaryButton = {
        padding: '7px 14px',
        borderRadius: 8,
        border: 0,
        background: colors.accent,
        color: colors.accentInk,
        fontSize: 13,
        fontWeight: 600,
        cursor: 'pointer',
        opacity: saving || running ? 0.6 : 1,
      }
      const secondaryButton = {
        padding: '7px 14px',
        borderRadius: 8,
        border: '1px solid ' + colors.border,
        background: 'transparent',
        color: colors.label,
        fontSize: 13,
        fontWeight: 500,
        cursor: 'pointer',
        opacity: saving || running ? 0.6 : 1,
      }

      return h(
        'div',
        { style: { maxWidth: 720, paddingBottom: 24 } },
        h('h2', { style: { margin: '0 0 6px', fontSize: 18, fontWeight: 600, color: colors.label } }, t('title')),
        h('p', { style: { margin: '0 0 16px', fontSize: 13, lineHeight: 1.6, color: colors.secondary } }, t('intro')),
        h(
          'div',
          { style: cardStyle },
          h(Row, { label: t('enabledLabel'), hint: t('enabledHint') }, h(Switch, {
            checked: form.enabled === true,
            label: t('enabledLabel'),
            onChange: (value) => update({ enabled: value }),
          })),
        ),
        // 宠物选择：别人装的时候 id 不一定叫 main，没有这一项就会「找不到桌宠」且无从改
        h(
          'div',
          { style: cardStyle },
          h(Row, { label: t('petLabel'), hint: t('petHint') },
            pets.length
              ? h(
                  'select',
                  {
                    value: form.petId,
                    onChange: (event) => update({ petId: event.target.value }),
                    style: Object.assign({}, inputStyle, { width: 180 }),
                  },
                  pets.indexOf(form.petId) === -1
                    ? h('option', { value: form.petId }, form.petId + ' ' + t('petMissing'))
                    : null,
                  pets.map((id) => h('option', { key: id, value: id }, id)),
                )
              : h('span', { style: { fontSize: 12, color: colors.secondary, maxWidth: 320, display: 'inline-block' } }, petsHint || t('petEmpty')),
          ),
        ),
        h(
          'div',
          { style: cardStyle },
          h(Row, { label: t('intervalLabel'), hint: t('intervalHint') },
            h('input', {
              type: 'number',
              min: 1,
              max: 1440,
              step: 1,
              value: form.intervalMinutes,
              onChange: (event) => update({ intervalMinutes: Number(event.target.value) }),
              style: Object.assign({}, inputStyle, { width: 96, textAlign: 'right' }),
            }),
          ),
          h('div', { style: { height: 12 } }),
          h(Row, { label: t('screenshotLabel'), hint: t('screenshotHint') },
            h('select', {
              value: form.captureMode || 'manual',
              onChange: (event) => update({ captureMode: event.target.value }),
              style: Object.assign({}, inputStyle, { width: 210 }),
            },
              h('option', { value: 'never' }, t('captureNever')),
              h('option', { value: 'manual' }, t('captureManual')),
              h('option', { value: 'always' }, t('captureAlways')),
            ),
          ),
          h('div', { style: { height: 12 } }),
          h(Row, { label: t('hoursLabel'), hint: t('hoursHint') },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
              h('input', {
                type: 'number',
                min: 0,
                max: 23,
                step: 1,
                value: form.activeStartHour,
                onChange: (event) => update({ activeStartHour: Number(event.target.value) }),
                style: Object.assign({}, inputStyle, { width: 64, textAlign: 'right' }),
              }),
              h('span', { style: { fontSize: 13, color: colors.secondary } }, '–'),
              h('input', {
                type: 'number',
                min: 1,
                max: 24,
                step: 1,
                value: form.activeEndHour,
                onChange: (event) => update({ activeEndHour: Number(event.target.value) }),
                style: Object.assign({}, inputStyle, { width: 64, textAlign: 'right' }),
              }),
            ),
          ),
          h('div', { style: { height: 12 } }),
          h(Row, { label: t('dailyLimitLabel'), hint: t('dailyLimitHint') },
            h('input', {
              type: 'number',
              min: 0,
              max: 500,
              step: 1,
              value: form.dailyLimit,
              onChange: (event) => update({ dailyLimit: Number(event.target.value) }),
              style: Object.assign({}, inputStyle, { width: 96, textAlign: 'right' }),
            }),
          ),
          h('div', { style: { height: 12 } }),
          h(Row, { label: t('triggerRuleLabel'), hint: t('triggerRuleHint') },
            h('select', {
              value: form.triggerRule || 'change',
              onChange: (event) => update({ triggerRule: event.target.value }),
              style: Object.assign({}, inputStyle, { width: 210 }),
            },
              h('option', { value: 'change' }, t('triggerChange')),
              h('option', { value: 'time' }, t('triggerTime')),
            ),
          ),
          form.triggerRule === 'change'
            ? h(Row, { label: t('cooldownLabel'), hint: t('cooldownHint') },
                h('input', {
                  type: 'number',
                  min: 10,
                  max: 1440,
                  step: 10,
                  value: form.unchangedCooldownMinutes,
                  onChange: (event) => update({ unchangedCooldownMinutes: Number(event.target.value) }),
                  style: Object.assign({}, inputStyle, { width: 96, textAlign: 'right' }),
                }),
              )
            : null,
          h('div', { style: { height: 12 } }),
          h(Row, { label: t('rememberLabel'), hint: t('rememberHint') }, h(Switch, {
            checked: form.rememberObservations === true,
            label: t('rememberLabel'),
            onChange: (value) => update({ rememberObservations: value }),
          })),
          h(
            'div',
            { style: Object.assign({}, hintStyle, { marginTop: 14, paddingTop: 10, borderTop: '1px solid ' + colors.border }) },
            t('todayLabel') + '：' + todayCount + t('todayUnit') + (form.dailyLimit > 0 ? ' / ' + form.dailyLimit : ''),
          ),
        ),
        h(
          'div',
          { style: cardStyle },
          h(Row, { label: t('archiveToggle'), hint: t('archiveHint') }, h(Switch, {
            checked: form.saveLocally === true,
            label: t('archiveToggle'),
            onChange: (value) => update({ saveLocally: value }),
          })),
          form.saveLocally === true
            ? h(
                'div',
                null,
                h(Check, {
                  label: t('archiveComment'),
                  checked: form.saveComment === true,
                  onChange: (value) => update({ saveComment: value }),
                }),
                h(Check, {
                  label: t('archiveContext'),
                  checked: form.saveContext === true,
                  onChange: (value) => update({ saveContext: value }),
                }),
                h(Check, {
                  label: t('archiveShot'),
                  checked: form.saveScreenshot === true,
                  disabled: (form.captureMode || 'manual') === 'never',
                  onChange: (value) => update({ saveScreenshot: value }),
                }),
                h('div', { style: hintStyle }, t('archiveShotHint')),
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' } },
                  h('span', { style: labelStyle }, t('retention')),
                  h('input', {
                    type: 'number',
                    min: 1,
                    max: 365,
                    step: 1,
                    value: form.retentionDays,
                    onChange: (event) => update({ retentionDays: Number(event.target.value) }),
                    style: Object.assign({}, inputStyle, { width: 88, textAlign: 'right' }),
                  }),
                  h('span', { style: hintStyle }, t('retentionHint')),
                ),
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' } },
                  h('button', { type: 'button', onClick: openFolder, style: secondaryButton }, t('openFolder')),
                  h('span', {
                    style: { fontSize: 12, color: colors.secondary, wordBreak: 'break-all' },
                  }, archive.dir || ''),
                ),
                h('div', { style: { marginTop: 14, fontSize: 12, fontWeight: 600, color: colors.label } }, t('recent')),
                archive.entries.length === 0
                  ? h('div', { style: hintStyle }, t('recentEmpty'))
                  : h(
                      'div',
                      null,
                      archive.entries.map((record, index) =>
                        h(ArchiveRow, { key: String(record.at) + '-' + index, record, t }),
                      ),
                    ),
              )
            : null,
        ),
        h(
          'div',
          { style: cardStyle },
          // 调用方式：极简通道自己调模型，绕开 /chat 的固定开销
          h(Row, { label: t('callModeLabel'), hint: t('callModeHint') },
            h('select', {
              value: form.callMode || 'minimal',
              onChange: (event) => update({ callMode: event.target.value }),
              style: Object.assign({}, inputStyle, { width: 210 }),
            },
              h('option', { value: 'minimal' }, t('callModeMinimal')),
              h('option', { value: 'chat' }, t('callModeChat')),
            ),
          ),
          (form.callMode || 'minimal') === 'minimal'
            ? h('div', { style: { marginTop: 10, fontSize: 12, lineHeight: 1.6, color: colors.secondary } },
                !caps.llm ? t('capNoLlm') : caps.attachment ? t('capOk') : t('capOk') + ' ' + t('capNoImage'))
            : null,
          h('div', { style: { height: 14 } }),
          (form.callMode || 'minimal') === 'minimal'
            ? h('div', null,
                h('div', { style: labelStyle }, t('personaLabel')),
                h('div', { style: hintStyle }, t('personaHint')),
                h('textarea', {
                  rows: 2,
                  value: form.persona || '',
                  onChange: (event) => update({ persona: event.target.value }),
                  style: Object.assign({}, inputStyle, { marginTop: 8, resize: 'vertical', lineHeight: 1.6 }),
                }),
                h('div', { style: { height: 12 } }),
                h('div', { style: labelStyle }, t('minimalLabel')),
                h('div', { style: hintStyle }, t('minimalHint')),
                h('textarea', {
                  rows: 2,
                  value: form.minimalPrompt || '',
                  onChange: (event) => update({ minimalPrompt: event.target.value }),
                  style: Object.assign({}, inputStyle, { marginTop: 8, resize: 'vertical', lineHeight: 1.6 }),
                }),
                h('div', { style: { height: 14 } }),
                h(Row, { label: t('historyLabel'), hint: t('historyHint') },
                  h('input', {
                    type: 'number',
                    min: 0,
                    max: 20,
                    step: 1,
                    value: form.historyRounds,
                    onChange: (event) => update({ historyRounds: Number(event.target.value) }),
                    style: Object.assign({}, inputStyle, { width: 96, textAlign: 'right' }),
                  }),
                ),
                h('div', { style: { height: 14 } }),
              )
            : null,
          h('div', { style: labelStyle }, t('promptLabel')),
          h('div', { style: hintStyle }, t('promptHint')),
          h('textarea', {
            rows: 3,
            value: form.prompt,
            placeholder: t('promptPlaceholder'),
            onChange: (event) => update({ prompt: event.target.value }),
            style: Object.assign({}, inputStyle, { marginTop: 8, resize: 'vertical', lineHeight: 1.6 }),
          }),
          h('div', { style: { height: 12 } }),
          h('div', { style: labelStyle }, t('skipLabel')),
          h('div', { style: hintStyle }, t('skipHint')),
          h('input', {
            type: 'text',
            value: Array.isArray(form.skipApps) ? form.skipApps.join(', ') : '',
            onChange: (event) => update({
              skipApps: event.target.value.split(',').map((item) => item.trim()).filter((item) => item !== ''),
            }),
            style: Object.assign({}, inputStyle, { marginTop: 8 }),
          }),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
          h('button', { type: 'button', onClick: save, disabled: saving, style: primaryButton }, saving ? t('saving') : t('save')),
          h('button', { type: 'button', onClick: run, disabled: running, style: secondaryButton }, running ? t('running') : t('run')),
          message ? h('span', { role: 'status', style: { fontSize: 12, color: colors.secondary, flex: '1 1 240px' } }, message) : null,
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-pet-look: dictionaries')
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'dsh-pet-look',
              order: 40,
              label: () => t('nav'),
              inject: () => ({ t }),
            },
            Section,
          ),
        )
      },
    }
  },
})
