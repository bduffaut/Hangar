<script setup lang="ts">
import {
  APP_WIDGET_MAX_ENTITIES,
  type AppWidgetView,
  type ProjectView,
  appWidgetCopy,
  isAppWidgetKind,
} from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import {
  BaseButton,
  BaseExpand,
  BaseField,
  BaseInput,
  BaseMessage,
  BasePassword,
  BaseSkeleton,
  useNotify,
} from '../../ui/index.ts'
import AppWidgetReading from '../apps/AppWidgetReading.vue'
import HgPanel from '../HgPanel.vue'

// The token for this app's home screen widget (D74). Hangar checks it with the app before keeping
// it, sealed, and never shows it again.
const props = defineProps<{ project: ProjectView }>()
const notify = useNotify()

const kind = computed(() =>
  isAppWidgetKind(props.project.catalogId) ? props.project.catalogId : null,
)
const copy = computed(() => (kind.value ? appWidgetCopy[kind.value] : null))

const view = ref<AppWidgetView | null>(null)
const error = ref<string | null>(null)
const editing = ref(false)
const busy = ref<'save' | 'remove' | null>(null)
const token = ref('')
const entities = ref('')

function apply(next: AppWidgetView) {
  view.value = next
  editing.value = false
  token.value = ''
  entities.value = next.entities.join(', ')
}

onMounted(async () => {
  if (!kind.value) return
  try {
    apply(await api('appWidget', { params: { id: props.project.id } }))
  } catch (e) {
    error.value = messageOf(e)
  }
})

async function save() {
  busy.value = 'save'
  error.value = null
  try {
    const list = entities.value
      .split(/[\s,]+/)
      .map((e) => e.trim())
      .filter(Boolean)
    apply(
      await api('setAppWidget', {
        params: { id: props.project.id },
        body: { token: token.value.trim(), entities: list },
      }),
    )
    notify.success('Widget saved. Add it to the home screen under Customize.')
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}

async function remove() {
  busy.value = 'remove'
  error.value = null
  try {
    apply(await api('clearAppWidget', { params: { id: props.project.id } }))
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <HgPanel
    v-if="kind && copy"
    :title="`Home screen widget: ${copy.title}`"
    :description="copy.description"
  >
    <BaseSkeleton v-if="!view && !error" height="3rem" />
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <template v-if="view">
      <BaseExpand swap>
        <div v-if="!editing" class="hg-widget-setup">
          <template v-if="view.configured">
            <AppWidgetReading
              v-if="view.reading"
              :reading="view.reading"
              class="hg-widget-preview"
            />
            <p v-else-if="view.problem" class="hg-muted hg-widget-line">{{ view.problem }}</p>
          </template>
          <p v-else class="hg-muted hg-widget-line">{{ copy.where }}</p>
          <div class="hg-widget-actions">
            <BaseButton
              variant="secondary"
              :label="view.configured ? 'Change token' : `Add ${copy.tokenLabel.toLowerCase()}`"
              @click="editing = true"
            />
            <BaseButton
              v-if="view.configured"
              variant="ghost"
              :loading="busy === 'remove'"
              label="Remove"
              @click="remove"
            />
          </div>
        </div>
        <form v-else class="hg-widget-setup" @submit.prevent="save">
          <BaseField :label="copy.tokenLabel" for="widget-token" :help="copy.where">
            <BasePassword id="widget-token" v-model="token" autocomplete="off" />
          </BaseField>
          <BaseField
            v-if="kind === 'home-assistant'"
            label="Entities to show"
            for="widget-entities"
            :help="`Up to ${APP_WIDGET_MAX_ENTITIES}, separated by commas. Leave empty to show how many lights are on.`"
          >
            <BaseInput
              id="widget-entities"
              v-model="entities"
              mono
              placeholder="sensor.outside_temperature, light.kitchen"
            />
          </BaseField>
          <div class="hg-widget-actions">
            <BaseButton
              type="submit"
              :loading="busy === 'save'"
              :disabled="!token.trim()"
              label="Check and save"
            />
            <BaseButton variant="ghost" label="Cancel" @click="apply(view)" />
          </div>
        </form>
      </BaseExpand>
    </template>
  </HgPanel>
</template>

<style scoped>
.hg-widget-setup {
  display: grid;
  gap: var(--hg-space-4);
  max-width: 36rem;
}
.hg-widget-line {
  margin: 0;
  font-size: var(--hg-size-base);
}
.hg-widget-preview {
  padding: var(--hg-space-3) var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-widget-actions {
  display: flex;
  gap: var(--hg-space-2);
}
</style>
