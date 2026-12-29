import { SkeletonListPage } from '@/components/ui/Skeleton'

/** Header, four stat cards, search + add, status chips, then the task table. */
export default function TasksLoading() {
  return <SkeletonListPage label="Loading tasks" action stats={4} search chips={4} toolbarAction rows={8} cols={5} />
}
