'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { useTheme } from 'next-themes'
import { motion, AnimatePresence } from 'framer-motion'
import { Bot, Send, Sparkles, Loader2, User, Trash2, FileDown, Archive, BarChart3 } from 'lucide-react'
import { useFinanceStore } from '@/lib/finance/store'
import { useHydrated } from '@/hooks/use-hydrated'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */
interface ChatMessage {
  role: 'user' | 'assistant' | 'tool'
  content: string
  timestamp: number
  chartData?: ChartDataPayload | null
}

interface ToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

interface ChartDataPayload {
  chartType: string
  title: string
  labels: string[]
  datasets: Array<{
    label: string
    data: number[]
    color: string
  }>
}

/* ------------------------------------------------------------------ */
/*  Constants                                                           */
/* ------------------------------------------------------------------ */
const CHAT_STORAGE_KEY = 'finflow-ai-chat-messages'
const PDF_ARCHIVES_KEY = 'finflow-ai-chat-pdfs'
const MAX_MESSAGES_BEFORE_COMPRESS = 50

/* ------------------------------------------------------------------ */
/*  Suggested prompts                                                   */
/* ------------------------------------------------------------------ */
const SUGGESTED_PROMPTS = [
  'Сколько я потратил в этом месяце?',
  'Дайте совет по экономии',
  'Как у меня дела с бюджетом?',
  'Проанализируйте мои расходы по категориям',
]

/* ------------------------------------------------------------------ */
/*  Animated thinking indicator                                         */
/* ------------------------------------------------------------------ */
function ThinkingIndicator() {
  return (
    <div className="flex items-center gap-2 px-1">
      <div className="relative flex items-center justify-center size-5">
        {/* Pulsing glow */}
        <motion.div
          className="absolute inset-0 rounded-full bg-primary/20"
          animate={{ scale: [1, 1.5, 1], opacity: [0.5, 0, 0.5] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        />
        {/* Center dot */}
        <motion.div
          className="size-2 rounded-full bg-primary"
          animate={{ scale: [0.8, 1.2, 0.8] }}
          transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
        />
      </div>
      <div className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="size-1.5 rounded-full bg-primary/50"
            animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }}
            transition={{
              duration: 0.8,
              repeat: Infinity,
              delay: i * 0.15,
              ease: 'easeInOut',
            }}
          />
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Simple markdown-ish renderer                                        */
/* ------------------------------------------------------------------ */
function renderContent(text: string) {
  const lines = text.split('\n')

  return lines.map((line, i) => {
    if (line.startsWith('### ')) {
      return <h4 key={i} className="text-sm font-semibold mt-3 mb-1">{line.slice(4)}</h4>
    }
    if (line.startsWith('## ')) {
      return <h3 key={i} className="text-base font-semibold mt-3 mb-1">{line.slice(3)}</h3>
    }
    if (line.startsWith('# ')) {
      return <h2 key={i} className="text-lg font-semibold mt-3 mb-1">{line.slice(2)}</h2>
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      return (
        <div key={i} className="flex gap-2 ml-1">
          <span className="text-primary mt-0.5 shrink-0">•</span>
          <span>{formatInline(line.slice(2))}</span>
        </div>
      )
    }

    const numberedMatch = line.match(/^(\d+)\.\s(.+)$/)
    if (numberedMatch) {
      return (
        <div key={i} className="flex gap-2 ml-1">
          <span className="text-primary font-medium shrink-0">{numberedMatch[1]}.</span>
          <span>{formatInline(numberedMatch[2])}</span>
        </div>
      )
    }

    if (line.trim() === '') {
      return <div key={i} className="h-2" />
    }

    return <p key={i}>{formatInline(line)}</p>
  })
}

function formatInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>
    }
    return part
  })
}

/* ------------------------------------------------------------------ */
/*  Chart renderer component                                            */
/* ------------------------------------------------------------------ */
function ChartRenderer({ data }: { data: ChartDataPayload }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const axisTickFill = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)'
  const gridStroke = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'

  const chartData = data.labels.map((label, i) => {
    const item: Record<string, string | number> = { name: label }
    data.datasets.forEach((ds) => {
      item[ds.label] = ds.data[i] ?? 0
    })
    return item
  })

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="mt-3 rounded-xl overflow-hidden relative"
      style={{
        border: '1px solid transparent',
        backgroundClip: 'padding-box',
      }}
    >
      {/* Gradient border effect */}
      <div
        className="absolute inset-0 rounded-xl p-[1px]"
        style={{
          background: isDark
            ? 'linear-gradient(135deg, rgba(16,185,129,0.4), rgba(6,182,212,0.2), rgba(16,185,129,0.1))'
            : 'linear-gradient(135deg, rgba(16,185,129,0.35), rgba(6,182,212,0.15), rgba(16,185,129,0.08))',
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />
      <div className={cn(
        'rounded-xl p-4',
        isDark ? 'bg-card/80' : 'bg-muted/30'
      )}>
        <p className="text-xs font-semibold mb-3 text-foreground flex items-center gap-1.5">
          <BarChart3 className="size-3.5 text-primary" />
          {data.title}
        </p>
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {data.chartType === 'bar' ? (
              <BarChart data={chartData} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 6" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="name" tick={{ fill: axisTickFill, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: axisTickFill, fontSize: 11 }} axisLine={false} tickLine={false} />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: isDark ? 'rgba(30,30,30,0.95)' : 'rgba(255,255,255,0.95)',
                    border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`,
                    borderRadius: '8px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    fontSize: '12px',
                  }}
                />
                {data.datasets.map((ds, i) => (
                  <Bar key={i} dataKey={ds.label} fill={ds.color || '#10b981'} radius={[4, 4, 0, 0]} />
                ))}
              </BarChart>
            ) : data.chartType === 'line' ? (
              <LineChart data={chartData} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 6" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="name" tick={{ fill: axisTickFill, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: axisTickFill, fontSize: 11 }} axisLine={false} tickLine={false} />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: isDark ? 'rgba(30,30,30,0.95)' : 'rgba(255,255,255,0.95)',
                    border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`,
                    borderRadius: '8px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    fontSize: '12px',
                  }}
                />
                {data.datasets.map((ds, i) => (
                  <Line key={i} type="monotone" dataKey={ds.label} stroke={ds.color || '#10b981'} strokeWidth={2} dot={{ r: 3 }} />
                ))}
              </LineChart>
            ) : data.chartType === 'pie' || data.chartType === 'doughnut' ? (
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey={data.datasets[0]?.label || 'value'}
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={data.chartType === 'doughnut' ? 40 : 0}
                  outerRadius={80}
                  paddingAngle={2}
                >
                  {chartData.map((_, idx) => {
                    const ds = data.datasets[0]
                    const colors = ['#10b981', '#ef4444', '#f59e0b', '#06b6d4', '#8b5cf6', '#ec4899', '#f97316', '#14b8a6']
                    const color = ds?.color || colors[idx % colors.length]
                    return <Cell key={idx} fill={color} />
                  })}
                </Pie>
                <RechartsTooltip />
                <Legend />
              </PieChart>
            ) : (
              <BarChart data={chartData}>
                <Bar dataKey={data.datasets[0]?.label || 'value'} fill="#10b981" />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </motion.div>
  )
}

/* ------------------------------------------------------------------ */
/*  Skeleton loading                                                     */
/* ------------------------------------------------------------------ */
function AiTabSkeleton() {
  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-border/50">
        <Skeleton className="h-6 w-40" />
      </div>
      <div className="flex-1 p-4 space-y-4">
        <Skeleton className="h-20 w-3/4" />
        <Skeleton className="h-16 w-2/3 ml-auto" />
        <Skeleton className="h-20 w-3/4" />
      </div>
      <div className="p-4 border-t border-border/50">
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  PDF / HTML export helper                                            */
/* ------------------------------------------------------------------ */
function generateChatPDF(messages: ChatMessage[]): void {
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>FinFlow — История чата</title>
      <style>
        body { font-family: system-ui, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; color: #1a1a1a; }
        .message { margin: 12px 0; padding: 12px; border-radius: 8px; }
        .user { background: #e8f5e9; margin-left: 20%; }
        .assistant { background: #f5f5f5; margin-right: 20%; }
        .meta { font-size: 11px; color: #666; margin-top: 4px; }
        h1 { color: #10b981; }
        hr { border: none; border-top: 1px solid #e5e7eb; margin: 20px 0; }
      </style>
    </head>
    <body>
      <h1>FinFlow — История чата с ИИ</h1>
      <p>Экспорт от ${new Date().toLocaleString('ru-RU')}</p>
      <hr/>
      ${messages.map(m => `
        <div class="message ${m.role}">
          <strong>${m.role === 'user' ? 'Вы' : 'ИИ-Ассистент'}</strong>
          <p>${m.content.replace(/\n/g, '<br/>')}</p>
          <div class="meta">${new Date(m.timestamp).toLocaleString('ru-RU')}</div>
        </div>
      `).join('')}
    </body>
    </html>
  `;

  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `finflow-chat-${new Date().toISOString().slice(0,10)}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ */
/*  Main AiTab component                                                */
/* ------------------------------------------------------------------ */
export function AiTab() {
  const hydrated = useHydrated()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const { toast } = useToast()

  const { accounts, transactions, categories, budgets, goals } = useFinanceStore()

  // ─── Load messages from localStorage on mount ───
  useEffect(() => {
    try {
      const saved = localStorage.getItem(CHAT_STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as ChatMessage[]
        setMessages(parsed)
      }
    } catch {
      // ignore parse errors
    }
  }, [])

  // ─── Save messages to localStorage on change ───
  useEffect(() => {
    if (messages.length > 0) {
      try {
        localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages))
      } catch {
        // ignore storage errors
      }
    }
  }, [messages])

  // ─── Auto-scroll to bottom when messages change ───
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isLoading])

  // ─── Clear chat handler ───
  const handleClearChat = useCallback(() => {
    setMessages([])
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY)
    } catch {
      // ignore
    }
    toast({
      title: 'Чат очищен',
      description: 'История чата удалена',
    })
  }, [toast])

  // ─── Compress chat handler ───
  const handleCompressChat = useCallback(() => {
    if (messages.length === 0) return

    // Generate and download HTML
    generateChatPDF(messages)

    // Save PDF metadata to localStorage
    try {
      const archivesRaw = localStorage.getItem(PDF_ARCHIVES_KEY)
      const archives = archivesRaw ? JSON.parse(archivesRaw) : []
      const newArchive = {
        id: `pdf-${Date.now()}`,
        name: `finflow-chat-${new Date().toISOString().slice(0,10)}.html`,
        date: new Date().toISOString(),
        size: messages.length,
      }
      archives.push(newArchive)
      localStorage.setItem(PDF_ARCHIVES_KEY, JSON.stringify(archives))
    } catch {
      // ignore
    }

    // Clear messages
    setMessages([])
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY)
    } catch {
      // ignore
    }

    toast({
      title: 'Чат сжат',
      description: 'История чата сохранена в файл и чат очищен',
    })
  }, [messages, toast])

  if (!hydrated) {
    return <AiTabSkeleton />
  }

  const storeData = { accounts, transactions, categories, budgets, goals }

  // Check if we should show the compress suggestion
  const shouldShowCompressSuggestion = messages.length >= MAX_MESSAGES_BEFORE_COMPRESS &&
    !messages.some(m => m.content.includes('Чат стал слишком длинным') && m.role === 'assistant')

  async function sendMessage(text: string) {
    if (!text.trim() || isLoading) return

    const userMessage: ChatMessage = {
      role: 'user',
      content: text.trim(),
      timestamp: Date.now(),
    }

    const newMessages = [...messages, userMessage]
    setMessages(newMessages)
    setInput('')
    setIsLoading(true)

    try {
      // Step 1: Send to AI chat endpoint with proper message format
      const apiMessages = newMessages
        .filter((m) => m.role !== 'tool')
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        }))

      const chatResponse = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiMessages }),
      })

      if (!chatResponse.ok) {
        throw new Error('Ошибка при обращении к ИИ')
      }

      const chatData = await chatResponse.json()
      const choice = chatData.choices?.[0]
      const aiMessage = choice?.message

      // Step 2: Check for tool calls
      if (aiMessage?.tool_calls && aiMessage.tool_calls.length > 0) {
        // Execute each tool call and collect results
        const toolResults: Array<{ id: string; name: string; content: string }> = []

        for (const toolCall of aiMessage.tool_calls as ToolCall[]) {
          try {
            const toolName = toolCall.function.name
            let toolArgs: Record<string, unknown> = {}
            try {
              toolArgs = JSON.parse(toolCall.function.arguments)
            } catch {
              // Use empty args if parsing fails
            }

            const toolResponse = await fetch('/api/ai-tools', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                tool: toolName,
                params: toolArgs,
                storeData,
              }),
            })

            if (!toolResponse.ok) {
              throw new Error(`Ошибка выполнения инструмента ${toolName}`)
            }

            const toolData = await toolResponse.json()
            toolResults.push({
              id: toolCall.id,
              name: toolName,
              content: JSON.stringify(toolData.result),
            })
          } catch (err) {
            toolResults.push({
              id: toolCall.id,
              name: toolCall.function.name,
              content: JSON.stringify({
                error: err instanceof Error ? err.message : 'Ошибка выполнения инструмента',
              }),
            })
          }
        }

        // Step 3: Check if any tool result contains chart data
        let chartPayload: ChartDataPayload | null = null
        for (const tr of toolResults) {
          try {
            const parsed = JSON.parse(tr.content)
            if (parsed && parsed.type === 'chart') {
              chartPayload = {
                chartType: parsed.chartType,
                title: parsed.title,
                labels: parsed.labels,
                datasets: parsed.datasets,
              }
            }
          } catch {
            // ignore
          }
        }

        // Step 4: Send tool results back to AI for a final response
        // Build properly formatted messages with tool_calls and tool results
        const messagesWithToolResults = [
          ...apiMessages,
          {
            role: 'assistant' as const,
            content: aiMessage.content || '',
            tool_calls: aiMessage.tool_calls,
          },
          ...toolResults.map((tr) => ({
            role: 'tool' as const,
            content: tr.content,
            tool_call_id: tr.id,
          })),
        ]

        const finalResponse = await fetch('/api/ai-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: messagesWithToolResults }),
        })

        if (!finalResponse.ok) {
          throw new Error('Ошибка при получении финального ответа')
        }

        const finalData = await finalResponse.json()
        const finalChoice = finalData.choices?.[0]
        const finalContent = finalChoice?.message?.content || 'Не удалось получить ответ.'

        setMessages([
          ...newMessages,
          {
            role: 'assistant',
            content: finalContent,
            timestamp: Date.now(),
            chartData: chartPayload,
          },
        ])
      } else {
        // No tool calls — direct response
        const content = aiMessage?.content || 'Не удалось получить ответ.'
        setMessages([
          ...newMessages,
          {
            role: 'assistant',
            content,
            timestamp: Date.now(),
          },
        ])
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Произошла неизвестная ошибка'
      setMessages([
        ...newMessages,
        {
          role: 'assistant',
          content: `⚠️ ${errorMessage}. Попробуйте ещё раз.`,
          timestamp: Date.now(),
        },
      ])
    } finally {
      setIsLoading(false)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage(input)
    }
  }

  function handleSuggestedPrompt(prompt: string) {
    sendMessage(prompt)
  }

  const formatTime = (ts: number) => {
    const d = new Date(ts)
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] md:h-[calc(100vh-6rem)]">
      {/* ─── Header with gradient accent ─── */}
      <div className="relative shrink-0">
        {/* Gradient accent line at top */}
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary/60 via-primary to-primary/40" />
        <div className="flex items-center gap-3 px-4 py-3 bg-card/80 backdrop-blur-md">
          <div className="relative flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/70 shadow-md shadow-primary/20">
            <Bot className="size-5 text-primary-foreground" />
            <div className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-500 border-2 border-card" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-semibold leading-tight">ИИ-Ассистент</h2>
            <p className="text-xs text-muted-foreground">
              {isLoading ? (
                <span className="flex items-center gap-1">
                  <motion.span
                    animate={{ opacity: [0.5, 1, 0.5] }}
                    transition={{ duration: 1.5, repeat: Infinity }}
                  >
                    Думает...
                  </motion.span>
                </span>
              ) : 'Онлайн'}
            </p>
          </div>
          {/* Chat action buttons */}
          <div className="flex items-center gap-1">
            {/* Compress chat button */}
            {messages.length > 10 && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-foreground"
                    title="Сжать чат"
                  >
                    <Archive className="size-3.5" />
                    <span className="sr-only">Сжать чат</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Сжать чат?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Вся история чата будет сохранена в HTML-файл, а чат будет очищен для продолжения диалога.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Отмена</AlertDialogCancel>
                    <AlertDialogAction onClick={handleCompressChat}>
                      Сжать
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {/* Clear chat button */}
            {messages.length > 0 && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    title="Очистить чат"
                  >
                    <Trash2 className="size-3.5" />
                    <span className="sr-only">Очистить чат</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Очистить чат?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Вся история чата будет удалена без возможности восстановления.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Отмена</AlertDialogCancel>
                    <AlertDialogAction onClick={handleClearChat}>
                      Очистить
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            <Badge variant="secondary" className="text-[10px] gap-1 shrink-0">
              <Sparkles className="size-3" />
              AI
            </Badge>
          </div>
        </div>
      </div>

      {/* ─── Messages area ─── */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto custom-scrollbar-list p-4 space-y-3"
      >
        {messages.length === 0 ? (
          /* ─── Empty state ─── */
          <div className="flex flex-col items-center justify-center h-full text-center">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
              className="flex flex-col items-center gap-5 max-w-sm"
            >
              {/* Bot avatar with gradient background and decorative pattern */}
              <div className="relative">
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-primary/10 via-primary/5 to-transparent scale-150 blur-xl" />
                <div className="relative flex size-20 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-primary/5 border border-primary/10">
                  <Bot className="size-10 text-primary/70" />
                </div>
                <motion.div
                  className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary/80 shadow-lg shadow-primary/30"
                  animate={{ scale: [1, 1.05, 1] }}
                  transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                >
                  <Sparkles className="size-3.5 text-primary-foreground" />
                </motion.div>
              </div>
              <div>
                <h3 className="text-lg font-semibold">Привет! Я ваш ИИ-Ассистент</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Задайте вопрос о ваших финансах, и я помогу разобраться
                </p>
              </div>
              {/* Suggested prompts as tag/chips with hover animation */}
              <div className="flex flex-wrap justify-center gap-2 mt-1">
                {SUGGESTED_PROMPTS.map((prompt, i) => (
                  <motion.button
                    key={prompt}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: 0.05 * i }}
                    onClick={() => handleSuggestedPrompt(prompt)}
                    className="group relative px-3.5 py-2 rounded-full text-xs text-foreground transition-all duration-200 hover:scale-105 hover:shadow-md overflow-hidden"
                  >
                    {/* Background with gradient on hover */}
                    <span className="absolute inset-0 rounded-full bg-muted/60 border border-border/50 group-hover:border-primary/30 group-hover:bg-primary/5 transition-all duration-200" />
                    <span className="absolute inset-0 rounded-full bg-gradient-to-r from-primary/10 to-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
                    <span className="relative font-medium">{prompt}</span>
                  </motion.button>
                ))}
              </div>
            </motion.div>
          </div>
        ) : (
          /* ─── Messages list ─── */
          <AnimatePresence initial={false}>
            {messages.map((msg, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className={cn(
                  'flex gap-2.5',
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                )}
              >
                {/* Bot avatar */}
                {msg.role !== 'user' && (
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/70 shadow-sm shadow-primary/20 mt-0.5">
                    <Bot className="size-3.5 text-primary-foreground" />
                  </div>
                )}
                {/* Message bubble */}
                <div
                  className={cn(
                    'max-w-[80%] text-sm leading-relaxed',
                    msg.role === 'user'
                      ? 'bg-gradient-to-br from-primary to-primary/90 text-primary-foreground rounded-2xl rounded-br-sm shadow-md shadow-primary/10 px-4 py-2.5'
                      : 'bg-card border border-border/50 rounded-2xl rounded-bl-sm shadow-sm px-4 py-2.5'
                  )}
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : msg.content ? (
                    <div className="space-y-0.5">{renderContent(msg.content)}</div>
                  ) : null}
                  {/* Render chart if present */}
                  {msg.chartData && <ChartRenderer data={msg.chartData} />}
                  {/* Timestamp */}
                  <p
                    className={cn(
                      'text-[10px] mt-1.5 select-none',
                      msg.role === 'user'
                        ? 'text-primary-foreground/40'
                        : 'text-muted-foreground/40'
                    )}
                  >
                    {formatTime(msg.timestamp)}
                  </p>
                </div>
                {/* User avatar */}
                {msg.role === 'user' && (
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-muted mt-0.5">
                    <User className="size-3.5 text-muted-foreground" />
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        )}

        {/* ─── Compress suggestion ─── */}
        <AnimatePresence>
          {shouldShowCompressSuggestion && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="flex gap-2.5 justify-start"
            >
              <div className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/70 shadow-sm shadow-primary/20">
                <Bot className="size-3.5 text-primary-foreground" />
              </div>
              <div className="bg-card border border-border/50 rounded-2xl rounded-bl-sm shadow-sm px-4 py-3 max-w-[80%]">
                <p className="text-sm">
                  💬 Чат стал слишком длинным. Рекомендую сжать его — вся история будет сохранена в HTML-файл, а чат будет очищен для продолжения.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2 gap-1.5 text-xs"
                  onClick={handleCompressChat}
                >
                  <FileDown className="size-3.5" />
                  Сжать чат
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ─── Loading indicator ─── */}
        <AnimatePresence>
          {isLoading && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="flex gap-2.5 justify-start"
            >
              <div className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/70 shadow-sm shadow-primary/20">
                <Bot className="size-3.5 text-primary-foreground" />
              </div>
              <div className="bg-card border border-border/50 rounded-2xl rounded-bl-sm shadow-sm px-4 py-3">
                <ThinkingIndicator />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ─── Input area with glassmorphism ─── */}
      <div className="shrink-0 glass-card p-3">
        <div className="flex items-end gap-2 max-w-3xl mx-auto">
          <div className="flex-1 relative">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Спросите о ваших финансах..."
              disabled={isLoading}
              rows={1}
              className={cn(
                'w-full resize-none rounded-xl border border-border/60 bg-background/60 px-4 py-2.5 text-sm',
                'placeholder:text-muted-foreground/50',
                'focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/40 focus:bg-background/80',
                'focus:shadow-[0_0_12px_rgba(16,185,129,0.08)]',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                'transition-all duration-200',
                'min-h-[40px] max-h-[120px]',
                'shadow-sm'
              )}
              style={{ height: 'auto' }}
              onInput={(e) => {
                const target = e.target as HTMLTextAreaElement
                target.style.height = 'auto'
                target.style.height = `${Math.min(target.scrollHeight, 120)}px`
              }}
            />
          </div>
          <Button
            size="icon"
            onClick={() => sendMessage(input)}
            disabled={!input.trim() || isLoading}
            className={cn(
              'size-10 shrink-0 rounded-xl transition-all duration-200',
              input.trim() && !isLoading
                ? 'bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/30 hover:scale-105'
                : 'bg-muted text-muted-foreground'
            )}
          >
            {isLoading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            <span className="sr-only">Отправить</span>
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground/40 text-center mt-1.5 select-none">
          ИИ может допускать ошибки. Проверяйте важную информацию.
        </p>
      </div>
    </div>
  )
}
