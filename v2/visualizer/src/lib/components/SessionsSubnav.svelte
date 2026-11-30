<script lang="ts">
  let { active }: { active: 'sessions' | 'qotd' } = $props();

  const tabs = [
    { id: 'sessions', href: '/sessions', label: 'All sessions' },
    { id: 'qotd', href: '/qotd', label: 'QOTD' },
  ] as const;
</script>

<div class="flex gap-1 bg-gray-100 dark:bg-gray-700 p-1 rounded-xl w-fit">
  {#each tabs as tab}
    <a
      href={tab.href}
      class="px-4 py-1.5 text-sm font-medium rounded-lg transition-colors {active === tab.id ? 'bg-white dark:bg-gray-600 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'}"
    >
      {tab.label}
    </a>
  {/each}
</div>
