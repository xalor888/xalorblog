import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useAdminStore = defineStore('admin', () => {
  const sidebarOpen = ref(false);
  const commandOpen = ref(false);
  const pendingCounts = ref<{ comments: number; messages: number; links: number }>({
    comments: 0,
    messages: 0,
    links: 0,
  });

  function setPending(next: Partial<{ comments: number; messages: number; links: number }>) {
    pendingCounts.value = { ...pendingCounts.value, ...next };
  }

  return { sidebarOpen, commandOpen, pendingCounts, setPending };
});
