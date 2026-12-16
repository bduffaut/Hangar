<script setup lang="ts">
import ConfirmDialog from 'primevue/confirmdialog'
import { useConfirm } from 'primevue/useconfirm'
import { watch } from 'vue'
import { useRoute } from 'vue-router'

// A question about one page does not follow the person to another.
const confirm = useConfirm()
const route = useRoute()
watch(
  () => route.path,
  () => confirm.close(),
)
</script>

<template>
  <ConfirmDialog :draggable="false" :style="{ width: '28rem', maxWidth: 'calc(100vw - 2rem)' }" />
</template>
