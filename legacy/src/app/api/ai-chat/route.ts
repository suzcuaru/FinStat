import { NextRequest, NextResponse } from 'next/server'
import ZAI from 'z-ai-web-dev-sdk'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/finance/auth'
import { maintenanceGuard } from '@/lib/finance/backups/maintenance'

const SYSTEM_PROMPT = `You are FinFlow AI — a financial assistant built into the FinFlow personal finance app. You communicate in Russian.

Your capabilities:
- Analyze the user's financial data (accounts, transactions, budgets, goals)
- Provide spending insights and recommendations
- Help create budgets and financial plans
- Explain financial concepts in simple terms
- Generate reports and summaries
- Create charts and visualizations of financial data

You have access to tools that let you read the user's financial data. Use them proactively to give data-driven advice.

When the user asks for a chart or visualization, use the create_chart_data tool to generate structured chart data that will be rendered in the chat.
When the user asks for a report, use the create_report tool to generate a structured text report.

Always be helpful, concise, and specific. Use numbers and data when possible. Format your responses with markdown for readability.`

const AI_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_accounts',
      description: 'Получить список всех счетов пользователя с балансами',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_transactions',
      description: 'Получить список транзакций. Можно фильтровать по количеству и типу.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Количество транзакций (по умолчанию 20)' },
          type: { type: 'string', enum: ['income', 'expense', 'all'], description: 'Тип транзакций' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_budgets',
      description: 'Получить статус бюджетов за текущий месяц',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_goals',
      description: 'Получить список финансовых целей с прогрессом',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_summary',
      description: 'Получить общую финансовую сводку: баланс, доходы, расходы, норма сбережений',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_category_breakdown',
      description: 'Получить разбивку расходов по категориям за текущий месяц',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_chart_data',
      description: 'Создать данные для графика на основе финансовых данных пользователя. Используйте этот инструмент, когда пользователь просит показать визуализацию, график или диаграмму.',
      parameters: {
        type: 'object',
        properties: {
          chartType: { type: 'string', enum: ['bar', 'line', 'pie', 'doughnut'], description: 'Тип графика' },
          title: { type: 'string', description: 'Заголовок графика' },
          labels: { type: 'array', items: { type: 'string' }, description: 'Подписи осей/сегментов' },
          datasets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                data: { type: 'array', items: { type: 'number' } },
                color: { type: 'string' },
              },
            },
            description: 'Наборы данных',
          },
        },
        required: ['chartType', 'title', 'labels', 'datasets'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_report',
      description: 'Создать структурированный текстовый отчёт на основе финансовых данных пользователя',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Заголовок отчёта' },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                heading: { type: 'string', description: 'Заголовок секции' },
                content: { type: 'string', description: 'Содержимое секции' },
              },
            },
            description: 'Секции отчёта',
          },
        },
        required: ['title', 'sections'],
      },
    },
  },
]

interface ToolCallFunction {
  name: string
  arguments: string
}

interface ToolCall {
  id: string
  type: 'function'
  function: ToolCallFunction
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

interface AIProviderConfig {
  activeProvider: 'builtin' | 'custom'
  apiUrl?: string
  apiKey?: string
  modelName?: string
}

async function getAIProviderConfig(userId: string): Promise<AIProviderConfig> {
  try {
    const user = await db.user.findUnique({ where: { id: userId } })
    if (user) {
      const raw = user.aiProviders
      const activeName = user.activeAiProvider
      if (typeof raw === 'string' && raw.length > 0 && raw !== '[]') {
        const providers = JSON.parse(raw) as Array<{
          name: string
          apiUrl: string
          apiKey: string
          modelName: string
        }>
        if (activeName && providers.length > 0) {
          const active = providers.find(p => p.name === activeName)
          if (active && active.apiUrl && active.apiKey && active.modelName) {
            return {
              activeProvider: 'custom',
              apiUrl: active.apiUrl,
              apiKey: active.apiKey,
              modelName: active.modelName,
            }
          }
        }
      }
    }
  } catch {
    // Field may not exist or parse error
  }
  return { activeProvider: 'builtin' }
}

function buildApiMessage(m: ChatMessage): Record<string, unknown> {
  const msg: Record<string, unknown> = {
    role: m.role,
    content: m.content,
  }
  if (m.tool_calls) {
    msg.tool_calls = m.tool_calls
  }
  if (m.tool_call_id) {
    msg.tool_call_id = m.tool_call_id
  }
  return msg
}

async function callCustomProvider(
  messages: Array<Record<string, unknown>>,
  tools: unknown[],
  userId: string
): Promise<unknown> {
  const config = await getAIProviderConfig(userId)

  if (config.activeProvider !== 'custom' || !config.apiUrl || !config.apiKey || !config.modelName) {
    // Fall back to built-in provider - messages already include system prompt
    const zai = await ZAI.create()
    return zai.chat.completions.create({
      // The SDK's ChatMessage type has no tool_calls / tool_call_id, which this route sends
      messages: messages as unknown as Parameters<typeof zai.chat.completions.create>[0]['messages'],
      tools,
      tool_choice: 'auto',
      thinking: { type: 'disabled' },
    })
  }

  // Custom provider: OpenAI-compatible API - messages already include system prompt
  const body: Record<string, unknown> = {
    model: config.modelName,
    messages,
    tools,
    tool_choice: 'auto',
  }

  const response = await fetch(`${config.apiUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`Custom AI provider error (${response.status}): ${errorText}`)
  }

  return response.json()
}

export async function POST(request: NextRequest) {
  // Во время восстановления из копии маршрут отвечает 503
  const maintenance = maintenanceGuard()
  if (maintenance) {
    return maintenance
  }
  try {
    const sessionUser = await getSessionUser(request)
    if (!sessionUser) {
      return NextResponse.json({ error: 'Требуется вход' }, { status: 401 })
    }

    const body = await request.json()
    const { messages, tools, systemOverride } = body as {
      messages: ChatMessage[]
      tools?: Array<Record<string, unknown>>
      systemOverride?: string
    }

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json(
        { error: 'Поле messages обязательно и должно быть массивом' },
        { status: 400 }
      )
    }

    // Build the messages array with system prompt injected server-side
    // Allow systemOverride for specialized tasks like auto-grouping
    const systemContent = systemOverride || SYSTEM_PROMPT
    const apiMessages = [
      { role: 'system' as const, content: systemContent },
      ...messages.map(buildApiMessage),
    ]

    // Include tools if provided (from client) or use default AI_TOOLS
    // For systemOverride (specialized tasks like auto-grouping), don't use tools
    const toolsToUse = systemOverride ? [] : (tools && tools.length > 0 ? tools : AI_TOOLS)

    // Try custom provider first, fall back to built-in
    let response: unknown
    try {
      response = await callCustomProvider(apiMessages, toolsToUse, sessionUser.id)
    } catch {
      // If custom provider fails, try built-in
      const zai = await ZAI.create()
      response = await zai.chat.completions.create({
        messages: apiMessages as unknown as Parameters<typeof zai.chat.completions.create>[0]['messages'],
        tools: toolsToUse,
        tool_choice: 'auto',
        thinking: { type: 'disabled' },
      })
    }

    return NextResponse.json(response)
  } catch (error) {
    console.error('AI Chat error:', error)
    const message = error instanceof Error ? error.message : 'Произошла ошибка при обращении к AI'
    return NextResponse.json(
      { error: message },
      { status: 500 }
    )
  }
}
