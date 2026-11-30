'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { KeyRound, Loader2, RefreshCw, Shield, Trash2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { apiPost, ApiError } from '@/lib/finance/api'
import { useAuthStore } from '@/lib/finance/auth-store'
import { useToast } from '@/hooks/use-toast'

/* ------------------------------------------------------------------ */
/*  Types and helpers                                                   */
/* ------------------------------------------------------------------ */
interface ManagedUser {
  id: string
  name: string
  role: 'admin' | 'user'
  createdAt: string
}

const ROLE_LABELS: Record<ManagedUser['role'], string> = {
  admin: 'Администратор',
  user: 'Пользователь',
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
  },
}

const cardVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 260, damping: 24 },
  },
}

function getErrorMessage(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback
}

/* ------------------------------------------------------------------ */
/*  Reset password dialog                                               */
/* ------------------------------------------------------------------ */
interface ResetPasswordDialogProps {
  user: ManagedUser | null
  onOpenChange: (open: boolean) => void
}

function ResetPasswordDialogInner({ user, onOpenChange }: ResetPasswordDialogProps) {
  const { toast } = useToast()
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (!user) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 8) {
      setError('Пароль должен содержать минимум 8 символов')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Пароли не совпадают')
      return
    }
    setIsSubmitting(true)
    setError('')
    try {
      await apiPost('setUserPassword', { userId: user.id, newPassword })
      toast({
        title: 'Пароль сброшен',
        description: `Новый пароль задан для пользователя «${user.name}»`,
      })
      onOpenChange(false)
    } catch (err) {
      setError(getErrorMessage(err, 'Не удалось сбросить пароль'))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Сбросить пароль</DialogTitle>
            <DialogDescription>
              Задайте новый пароль для пользователя «{user.name}»
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="reset-password-new">Новый пароль</Label>
              <Input
                id="reset-password-new"
                type="password"
                value={newPassword}
                onChange={(e) => { setNewPassword(e.target.value); setError('') }}
                autoComplete="new-password"
                required
              />
              <p className="text-xs text-muted-foreground">
                Минимум 8 символов
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reset-password-confirm">Подтвердите пароль</Label>
              <Input
                id="reset-password-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => { setConfirmPassword(e.target.value); setError('') }}
                autoComplete="new-password"
                required
              />
            </div>
            {error && (
              <p className="text-sm font-medium text-destructive text-center">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !newPassword || !confirmPassword}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {isSubmitting && <Loader2 className="size-3.5 mr-1 animate-spin" />}
              Сохранить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ResetPasswordDialog(props: ResetPasswordDialogProps) {
  if (!props.user) return null
  // Remount for each user to reset form state
  return <ResetPasswordDialogInner key={props.user.id} {...props} />
}

/* ------------------------------------------------------------------ */
/*  Admin section — user management                                     */
/* ------------------------------------------------------------------ */
export function AdminSection() {
  const { toast } = useToast()
  const currentUserId = useAuthStore((s) => s.user?.id ?? null)

  const [users, setUsers] = useState<ManagedUser[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [resetPasswordUser, setResetPasswordUser] = useState<ManagedUser | null>(null)
  const [deleteUserTarget, setDeleteUserTarget] = useState<ManagedUser | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const loadUsers = useCallback(async () => {
    setIsLoading(true)
    try {
      const data = await apiPost<{ users?: ManagedUser[] }>('listUsers')
      setUsers(data.users ?? [])
    } catch (e) {
      toast({
        title: 'Ошибка',
        description: getErrorMessage(e, 'Не удалось загрузить список пользователей'),
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  const handleRoleChange = useCallback(async (user: ManagedUser, role: ManagedUser['role']) => {
    if (role === user.role) return
    try {
      await apiPost('setUserRole', { userId: user.id, role })
      toast({
        title: 'Роль изменена',
        description: `Пользователь «${user.name}» — ${ROLE_LABELS[role]}`,
      })
    } catch (e) {
      toast({
        title: 'Ошибка',
        description: getErrorMessage(e, 'Не удалось изменить роль'),
        variant: 'destructive',
      })
    }
    // Перечитаем список в любом случае — сервер может отклонить смену роли
    await loadUsers()
  }, [toast, loadUsers])

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteUserTarget) return
    setIsDeleting(true)
    try {
      await apiPost('deleteUser', { userId: deleteUserTarget.id })
      toast({
        title: 'Пользователь удалён',
        description: `Учётная запись «${deleteUserTarget.name}» удалена`,
      })
      setDeleteUserTarget(null)
      await loadUsers()
    } catch (e) {
      toast({
        title: 'Ошибка',
        description: getErrorMessage(e, 'Не удалось удалить пользователя'),
        variant: 'destructive',
      })
    } finally {
      setIsDeleting(false)
    }
  }, [deleteUserTarget, toast, loadUsers])

  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={cardVariants}>
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Shield className="size-4.5 text-primary" />
              <div>
                <CardTitle className="text-base">Учётные записи</CardTitle>
                <CardDescription>
                  Роли, сброс пароля и удаление пользователей
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto size-8 text-muted-foreground hover:text-primary"
                onClick={() => void loadUsers()}
                disabled={isLoading}
                title="Обновить список"
              >
                <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoading && users.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <Loader2 className="size-6 animate-spin text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Загрузка списка…</p>
              </div>
            ) : users.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <Shield className="size-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Список пользователей пуст</p>
              </div>
            ) : (
              <div className="space-y-2">
                {users.map((user) => {
                  const isSelf = user.id === currentUserId
                  const createdDate = new Date(user.createdAt).toLocaleDateString('ru-RU', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  })
                  return (
                    <div
                      key={user.id}
                      className="flex flex-wrap items-center gap-3 rounded-lg border border-border/50 p-3 transition-all hover:border-border hover:shadow-sm"
                    >
                      {/* Avatar + name + meta */}
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/80 to-primary text-primary-foreground text-xs font-bold">
                          {user.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-medium truncate">
                              {user.name}
                            </span>
                            <Badge
                              variant="secondary"
                              className="text-[10px] shrink-0"
                            >
                              {ROLE_LABELS[user.role]}
                            </Badge>
                            {isSelf && (
                              <Badge variant="outline" className="text-[10px] shrink-0">
                                Это вы
                              </Badge>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            Создан {createdDate}
                          </span>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-2">
                        {isSelf ? (
                          <span className="text-xs text-muted-foreground px-2">
                            Роль нельзя изменить у себя
                          </span>
                        ) : (
                          <Select
                            value={user.role}
                            onValueChange={(v) => void handleRoleChange(user, v as ManagedUser['role'])}
                          >
                            <SelectTrigger className="w-40 h-8 text-xs" size="sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="admin">Администратор</SelectItem>
                              <SelectItem value="user">Пользователь</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                        {!isSelf && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="gap-1 h-8 px-2 text-xs text-muted-foreground hover:text-primary"
                              onClick={() => setResetPasswordUser(user)}
                            >
                              <KeyRound className="size-3" />
                              Сбросить пароль
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="size-8 p-0 text-muted-foreground hover:text-destructive"
                              onClick={() => setDeleteUserTarget(user)}
                              title="Удалить пользователя"
                            >
                              <Trash2 className="size-3.5" />
                              <span className="sr-only">Удалить</span>
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Последний администратор не может быть удалён или лишён роли.
            </p>
          </CardContent>
        </Card>
      </motion.div>

      {/* Reset password dialog */}
      <ResetPasswordDialog
        user={resetPasswordUser}
        onOpenChange={(open) => { if (!open) setResetPasswordUser(null) }}
      />

      {/* Delete user confirmation */}
      <AlertDialog
        open={deleteUserTarget !== null}
        onOpenChange={(open) => { if (!open) setDeleteUserTarget(null) }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить пользователя?</AlertDialogTitle>
            <AlertDialogDescription>
              Учётная запись «{deleteUserTarget?.name}» и все её данные будут удалены.
              Это действие невозможно отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting && <Loader2 className="size-3.5 mr-1 animate-spin" />}
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  )
}
