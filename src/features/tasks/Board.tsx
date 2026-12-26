import {
  closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { STATUS_ICON } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { canManageTask } from '@/lib/permissions'
import { assigneeIds, type BoardColumn, type Task } from '@/lib/types'
import { useNarrow } from '@/lib/viewport'
import { useUpdateTask } from './api'
import { useTaskPanel } from './TaskPanel'
import { StatusPicker } from './pickers'
import { TaskCard } from './TaskRow'

type Lanes = Record<string, Task[]>

/** Kanban board. Drag a card between columns to change its status; the database checks the move. */
export function Board({ columns, tasks, onAdd }: { columns: BoardColumn[]; tasks: Task[]; onAdd: (col: BoardColumn) => void }) {
  const { pick } = useT()
  const panel = useTaskPanel()
  const update = useUpdateTask()
  const narrow = useNarrow()
  const coreByStatus = useMemo(() => new Map(columns.filter((c) => c.is_core).map((c) => [c.status, c.id])), [columns])

  const build = (): Lanes => {
    const lanes: Lanes = Object.fromEntries(columns.map((c) => [c.id, []]))
    for (const task of tasks) {
      const col = task.column_id && lanes[task.column_id] ? task.column_id : coreByStatus.get(task.status)
      if (col) lanes[col].push(task)
    }
    for (const k in lanes) lanes[k].sort((a, b) => a.sort_order - b.sort_order)
    return lanes
  }
  const [lanes, setLanes] = useState<Lanes>(build)
  const [active, setActive] = useState<Task | null>(null)
  useEffect(() => { if (!active) setLanes(build()) }, [tasks, columns]) // eslint-disable-line react-hooks/exhaustive-deps

  const sensors = useSensors(
    // A mouse drags at once; a finger must hold first, so moving it scrolls the list as people expect.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const laneOf = (id: string) => (id in lanes ? id : Object.keys(lanes).find((k) => lanes[k].some((t) => t.id === id)))

  const onStart = (e: DragStartEvent) => setActive(tasks.find((t) => t.id === e.active.id) ?? null)

  const onOver = ({ active: a, over }: DragOverEvent) => {
    if (!over) return
    const from = laneOf(String(a.id))
    const to = laneOf(String(over.id))
    if (!from || !to || from === to) return
    setLanes((prev) => {
      const moving = prev[from].find((t) => t.id === a.id)!
      const idx = to === over.id ? prev[to].length : prev[to].findIndex((t) => t.id === over.id)
      const next = [...prev[to]]
      next.splice(idx < 0 ? next.length : idx, 0, moving)
      return { ...prev, [from]: prev[from].filter((t) => t.id !== a.id), [to]: next }
    })
  }

  const onEnd = ({ active: a, over }: DragEndEvent) => {
    const task = active
    setActive(null)
    if (!over || !task) return setLanes(build())
    const lane = laneOf(String(a.id))!
    let list = lanes[lane]
    const from = list.findIndex((t) => t.id === a.id)
    const to = over.id === lane ? list.length - 1 : list.findIndex((t) => t.id === over.id)
    if (to >= 0 && from !== to) {
      list = [...list]
      list.splice(to, 0, list.splice(from, 1)[0])
      setLanes((p) => ({ ...p, [lane]: list }))
    }
    // New order = halfway between the neighbours.
    const i = list.findIndex((t) => t.id === a.id)
    const before = list[i - 1]?.sort_order
    const after = list[i + 1]?.sort_order
    const sort_order = before != null && after != null ? (before + after) / 2 : before != null ? before + 1 : after != null ? after - 1 : task.sort_order
    if (lane !== task.column_id || sort_order !== task.sort_order) {
      update.mutate({ id: task.id, patch: { column_id: lane, sort_order, status: columns.find((c) => c.id === lane)!.status } })
    }
  }

  if (narrow) return <PhoneBoard columns={columns} lanes={lanes} onOpen={panel.open} onAdd={onAdd} />

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd}
      onDragCancel={() => { setActive(null); setLanes(build()) }}>
      <div className="flex h-full gap-3 overflow-x-auto px-3 pb-4 sm:px-8">
        {columns.map((col) => (
          <Lane key={col.id} col={col} title={pick(col)} tasks={lanes[col.id] ?? []} onOpen={panel.open} onAdd={() => onAdd(col)} />
        ))}
      </div>
      <DragOverlay>{active && <TaskCard task={active} dragging />}</DragOverlay>
    </DndContext>
  )
}

/**
 * Phone: one status at a time, chosen from the tabs, and the page scrolls as a whole. No dragging:
 * the status button on each card moves it.
 */
function PhoneBoard({ columns, lanes, onOpen, onAdd }: { columns: BoardColumn[]; lanes: Lanes; onOpen: (id: string) => void; onAdd: (col: BoardColumn) => void }) {
  const { t, pick } = useT()
  const me = useMe()
  const update = useUpdateTask()
  const [chosen, setChosen] = useState<string | null>(null)
  // Opens on work under way, or else on the first status that has tasks.
  const has = (c: BoardColumn) => (lanes[c.id]?.length ?? 0) > 0
  const col = columns.find((c) => c.id === chosen) ?? columns.find((c) => c.status === 'in_progress' && has(c)) ?? columns.find(has) ?? columns[0]
  if (!col) return null
  const list = lanes[col.id] ?? []
  return (
    <div className="px-3 pb-6 sm:px-8">
      <div role="tablist" className="scrollbar-thin sticky top-0 z-10 -mx-3 flex gap-1.5 overflow-x-auto bg-bg px-3 py-2 sm:-mx-8 sm:px-8">
        {columns.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={c.id === col.id} onClick={() => setChosen(c.id)}
            className={cn('flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px]', c.id === col.id ? 'border-fg bg-fg text-bg' : 'border-line bg-surface')}>
            <span className="bidi">{pick(c)}</span><span className="font-num text-xs opacity-75">{lanes[c.id]?.length ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-3 pt-2">
        {list.map((x) => (
          <div key={x.id}>
            <TaskCard task={x} onOpen={() => onOpen(x.id)} />
            {(canManageTask(me, x) || assigneeIds(x).includes(me.id)) && (
              <div className="flex items-center justify-end gap-1 px-1 pt-1 text-xs text-muted">{t('task.status')}:
                <StatusPicker value={x.status} onChange={(status) => update.mutate({ id: x.id, patch: { status } })} />
              </div>
            )}
          </div>
        ))}
        {!list.length && <p className="py-8 text-center text-sm text-muted">{t('common.noTasks')}</p>}
        <button type="button" onClick={() => onAdd(col)} className="press flex h-11 items-center justify-center gap-2 rounded-[10px] border border-dashed border-line text-sm text-muted">
          <Plus className="size-4" /> {t('task.new')}
        </button>
      </div>
    </div>
  )
}

function Lane({ col, title, tasks, onOpen, onAdd }: { col: BoardColumn; title: string; tasks: Task[]; onOpen: (id: string) => void; onAdd: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.id })
  return (
    <div data-status={col.status} className="lane flex w-[290px] shrink-0 flex-col rounded-xl bg-raised">
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        {STATUS_ICON[col.status]}
        <span className="bidi text-[13px] font-semibold">{title}</span>
        <span className="font-num text-xs text-muted">{tasks.length}</span>
        <span className="flex-1" />
        <button onClick={onAdd} aria-label={title} className="tap rounded-md p-1 text-muted hover:bg-chip hover:text-fg"><Plus className="size-4" /></button>
      </div>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className={`scrollbar-thin flex min-h-[80px] flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2 ${isOver ? 'rounded-b-xl bg-chip' : ''}`}>
          {tasks.map((t) => <SortableCard key={t.id} task={t} onOpen={() => onOpen(t.id)} />)}
        </div>
      </SortableContext>
    </div>
  )
}

function SortableCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }} {...attributes} {...listeners}>
      <TaskCard task={task} onOpen={onOpen} />
    </div>
  )
}
