<script setup lang="ts" generic="T extends Record<string, any>">
import { computed, ref, watch } from 'vue';
import {
  useVueTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  FlexRender,
  type ColumnDef,
  type SortingState,
  type RowSelectionState,
} from '@tanstack/vue-table';
import { ArrowUpDown, ArrowUp, ArrowDown, Search, ChevronLeft, ChevronRight, X } from 'lucide-vue-next';
import UiCheckbox from './UiCheckbox.vue';
import UiButton from './UiButton.vue';
import UiSelect from './UiSelect.vue';

const props = withDefaults(
  defineProps<{
    data: T[];
    columns: ColumnDef<T, any>[];
    loading?: boolean;
    searchable?: boolean;
    searchPlaceholder?: string;
    selectable?: boolean;
    emptyText?: string;
    rowIdKey?: string;
    serverPagination?: {
      page: number;
      pageSize: number;
      total: number;
    };
    defaultPageSize?: number;
  }>(),
  {
    loading: false,
    searchable: false,
    searchPlaceholder: '筛选当前表格…',
    selectable: false,
    emptyText: '暂无数据',
    rowIdKey: 'id',
    defaultPageSize: 15,
  },
);

const emit = defineEmits<{
  (e: 'selection-change', rows: T[]): void;
  (e: 'page-change', page: number): void;
  (e: 'clear-selection'): void;
}>();

const sorting = ref<SortingState>([]);
const globalFilter = ref('');
const rowSelection = ref<RowSelectionState>({});

const table = useVueTable({
  get data() {
    return props.data;
  },
  get columns() {
    return props.columns;
  },
  getRowId: (row, idx) => String(row[props.rowIdKey] ?? idx),
  state: {
    get sorting() { return sorting.value; },
    get globalFilter() { return globalFilter.value; },
    get rowSelection() { return rowSelection.value; },
  },
  initialState: {
    pagination: { pageIndex: 0, pageSize: props.defaultPageSize },
  },
  enableRowSelection: props.selectable,
  onSortingChange: (updater) => {
    sorting.value = typeof updater === 'function' ? updater(sorting.value) : updater;
  },
  onGlobalFilterChange: (updater) => {
    globalFilter.value = typeof updater === 'function' ? updater(globalFilter.value) : updater;
  },
  onRowSelectionChange: (updater) => {
    rowSelection.value = typeof updater === 'function' ? updater(rowSelection.value) : updater;
  },
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
  getFilteredRowModel: getFilteredRowModel(),
  ...(props.serverPagination ? {} : { getPaginationRowModel: getPaginationRowModel() }),
});

const selectedRows = computed(() => table.getSelectedRowModel().rows.map((r) => r.original));
watch(selectedRows, (rows) => emit('selection-change', rows));
watch(() => props.data, () => { rowSelection.value = {}; });

function clearSelection() {
  rowSelection.value = {};
  emit('clear-selection');
}

const totalPages = computed(() => {
  if (props.serverPagination) {
    return Math.max(1, Math.ceil(props.serverPagination.total / Math.max(1, props.serverPagination.pageSize)));
  }
  return Math.max(1, table.getPageCount());
});

const currentPage = computed(() => {
  if (props.serverPagination) return props.serverPagination.page;
  return table.getState().pagination.pageIndex + 1;
});

const totalCount = computed(() => {
  if (props.serverPagination) return props.serverPagination.total;
  return table.getFilteredRowModel().rows.length;
});

function prevPage() {
  if (props.serverPagination) emit('page-change', Math.max(1, props.serverPagination.page - 1));
  else table.previousPage();
}
function nextPage() {
  if (props.serverPagination) emit('page-change', Math.min(totalPages.value, props.serverPagination.page + 1));
  else table.nextPage();
}

const pageSizeOptions = [
  { value: 10, label: '10 条/页' },
  { value: 15, label: '15 条/页' },
  { value: 30, label: '30 条/页' },
  { value: 50, label: '50 条/页' },
];
</script>

<template>
  <div class="space-y-3">
    <!-- 工具栏 -->
    <div v-if="searchable || $slots.toolbar" class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
        <div v-if="searchable" class="relative w-full sm:w-64">
          <Search class="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            v-model="globalFilter"
            type="search"
            class="field-input !h-9 !pl-9 !text-sm"
            :placeholder="searchPlaceholder"
            aria-label="筛选表格"
          />
        </div>
        <slot name="toolbar" />
      </div>
      <div v-if="$slots['toolbar-right']" class="flex items-center gap-2 shrink-0">
        <slot name="toolbar-right" />
      </div>
    </div>

    <!-- 批量操作浮条 -->
    <Transition
      enter-active-class="transition-all duration-200 ease-out"
      leave-active-class="transition-all duration-150 ease-in"
      enter-from-class="opacity-0 -translate-y-1"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="selectable && selectedRows.length > 0"
        class="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[var(--r-md)] bg-[var(--ink)] text-[var(--paper)] text-xs sm:text-sm"
      >
        <div class="flex items-center gap-3">
          <span class="font-medium tabular-nums">已选中 {{ selectedRows.length }} 项</span>
          <button
            type="button"
            class="inline-flex items-center gap-1 opacity-75 hover:opacity-100 bg-transparent border-0 text-inherit text-xs cursor-pointer"
            @click="clearSelection"
          >
            <X class="w-3.5 h-3.5" /> 取消选择
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <slot name="batch-actions" :rows="selectedRows" :clear="clearSelection" />
        </div>
      </div>
    </Transition>

    <!-- 表格主体 -->
    <div class="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] overflow-hidden">
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-sm">
          <thead>
            <tr
              v-for="hg in table.getHeaderGroups()"
              :key="hg.id"
              class="border-b border-[var(--rule)] bg-[var(--paper)]/80"
            >
              <th v-if="selectable" class="w-10 px-4 py-3 text-left">
                <UiCheckbox
                  :model-value="table.getIsAllPageRowsSelected() ? true : table.getIsSomePageRowsSelected() ? 'indeterminate' : false"
                  aria-label="全选当前页"
                  @update:model-value="(v) => table.toggleAllPageRowsSelected(v)"
                />
              </th>
              <th
                v-for="header in hg.headers"
                :key="header.id"
                class="px-4 py-3 text-xs font-medium text-[var(--ink-muted)] whitespace-nowrap select-none"
                :class="(header.column.columnDef.meta as any)?.align === 'right' ? 'text-right' : 'text-left'"
              >
                <button
                  v-if="!header.isPlaceholder && header.column.getCanSort()"
                  type="button"
                  class="inline-flex items-center gap-1 bg-transparent border-0 p-0 text-inherit cursor-pointer hover:text-[var(--ink)] transition-colors"
                  @click="header.column.toggleSorting(header.column.getIsSorted() === 'asc')"
                >
                  <FlexRender :render="header.column.columnDef.header" :props="header.getContext()" />
                  <ArrowUp v-if="header.column.getIsSorted() === 'asc'" class="w-3.5 h-3.5 text-[var(--seal)]" />
                  <ArrowDown v-else-if="header.column.getIsSorted() === 'desc'" class="w-3.5 h-3.5 text-[var(--seal)]" />
                  <ArrowUpDown v-else class="w-3 h-3 opacity-45" />
                </button>
                <FlexRender v-else-if="!header.isPlaceholder" :render="header.column.columnDef.header" :props="header.getContext()" />
              </th>
            </tr>
          </thead>

          <tbody>
            <template v-if="loading">
              <tr v-for="n in 5" :key="`sk-${n}`" class="border-b border-[var(--rule)] last:border-0">
                <td v-if="selectable" class="px-4 py-3.5"><div class="h-4 w-4 rounded bg-[var(--paper-wash)] animate-pulse" /></td>
                <td v-for="(col, idx) in columns" :key="`skc-${String(col.id ?? (col as any).accessorKey ?? idx)}`" class="px-4 py-3.5">
                  <div class="h-4 w-24 max-w-full rounded bg-[var(--paper-wash)] animate-pulse" />
                </td>
              </tr>
            </template>

            <template v-else-if="table.getRowModel().rows.length">
              <tr
                v-for="row in table.getRowModel().rows"
                :key="row.id"
                class="border-b border-[var(--rule)] last:border-0 transition-colors hover:bg-[var(--paper-wash)]/45"
                :class="{ 'bg-[var(--seal-soft)]/50': row.getIsSelected() }"
              >
                <td v-if="selectable" class="w-10 px-4 py-3.5 align-middle">
                  <UiCheckbox
                    :model-value="row.getIsSelected()"
                    aria-label="选择此行"
                    @update:model-value="(v) => row.toggleSelected(v)"
                  />
                </td>
                <td
                  v-for="cell in row.getVisibleCells()"
                  :key="cell.id"
                  class="px-4 py-3.5 align-middle"
                  :class="(cell.column.columnDef.meta as any)?.align === 'right' ? 'text-right' : 'text-left'"
                >
                  <FlexRender :render="cell.column.columnDef.cell" :props="cell.getContext()" />
                </td>
              </tr>
            </template>

            <tr v-else>
              <td :colspan="columns.length + (selectable ? 1 : 0)" class="px-4 py-14 text-center text-sm text-[var(--ink-muted)]">
                {{ emptyText }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 底部分页条 -->
      <div
        v-if="totalCount > 0 && (totalPages > 1 || !serverPagination)"
        class="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] px-4 py-2.5 bg-[var(--paper)]/50 text-xs text-[var(--ink-muted)]"
      >
        <div class="flex items-center gap-3 tabular-nums">
          <span>共 {{ totalCount }} 条</span>
          <UiSelect
            v-if="!serverPagination"
            :model-value="table.getState().pagination.pageSize"
            :options="pageSizeOptions"
            class="!h-7 !w-[104px] !text-xs"
            aria-label="每页条数"
            @update:model-value="(v) => table.setPageSize(Number(v) || 15)"
          />
        </div>
        <div class="flex items-center gap-2">
          <span class="tabular-nums">第 {{ currentPage }} / {{ totalPages }} 页</span>
          <UiButton variant="outline" size="icon" class="!h-7 !w-7" :disabled="currentPage <= 1" aria-label="上一页" @click="prevPage">
            <ChevronLeft class="w-3.5 h-3.5" />
          </UiButton>
          <UiButton variant="outline" size="icon" class="!h-7 !w-7" :disabled="currentPage >= totalPages" aria-label="下一页" @click="nextPage">
            <ChevronRight class="w-3.5 h-3.5" />
          </UiButton>
        </div>
      </div>
    </div>
  </div>
</template>
