<script setup lang="ts">
import { authCopy, brand } from '@hangar/shared'
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { messageOf } from '../api/client.ts'
import { goToGithub } from '../lib/github.ts'
import BrandMark from '../brand/BrandMark.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseButton, BaseField, BaseInput, BaseMessage, BasePassword } from '../ui/index.ts'

useDocumentTitle(authCopy.signIn)
const session = useSessionStore()
const router = useRouter()
const route = useRoute()
const username = ref('')
const password = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

async function signInWithGithub() {
  busy.value = true
  error.value = null
  try {
    await goToGithub({ purpose: 'login' })
  } catch (e) {
    error.value = messageOf(e)
    busy.value = false
  }
}

async function signIn() {
  busy.value = true
  error.value = null
  try {
    await session.login(username.value, password.value)
    const next =
      typeof route.query.next === 'string' && route.query.next.startsWith('/')
        ? route.query.next
        : '/'
    await router.replace(next)
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="hg-login">
    <div class="hg-login-intro">
      <BrandMark :size="34" />
      <h1 class="hg-display">{{ authCopy.signInTitle }}</h1>
      <p class="hg-muted">{{ brand.tagline }}</p>
    </div>
    <form class="hg-login-card hg-glass" @submit.prevent="signIn">
      <BaseField :label="authCopy.username" for="login-username">
        <BaseInput id="login-username" v-model="username" autocomplete="username" />
      </BaseField>
      <BaseField :label="authCopy.password" for="login-password">
        <BasePassword id="login-password" v-model="password" autocomplete="current-password" />
      </BaseField>
      <BaseMessage v-if="route.query.expired && !error" tone="info">{{
        authCopy.sessionExpired
      }}</BaseMessage>
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
      <BaseButton type="submit" variant="primary" :loading="busy" :label="authCopy.signIn" fluid />
      <template v-if="session.githubSignIn">
        <p class="hg-login-or" aria-hidden="true">{{ authCopy.or }}</p>
        <BaseButton
          icon="github"
          :label="authCopy.withGithub"
          :disabled="busy"
          fluid
          @click="signInWithGithub"
        />
      </template>
    </form>
  </main>
</template>

<style scoped>
/* The title sits straight on the chart; only the form, the instrument, gets glass. */
.hg-login {
  min-height: 100dvh;
  display: grid;
  grid-template-columns: minmax(0, 30rem) minmax(0, 24rem);
  align-content: center;
  justify-content: center;
  align-items: center;
  gap: var(--hg-space-7) clamp(var(--hg-space-6), 8vw, 8rem);
  padding: var(--hg-space-6) var(--hg-space-5);
}
.hg-login-intro {
  display: grid;
  gap: var(--hg-space-4);
  justify-items: start;
}
.hg-login-intro .hg-display {
  font-size: clamp(var(--hg-size-xxl), 1.5rem + 3vw, var(--hg-size-hero));
}
.hg-login-intro p {
  font-size: var(--hg-size-md);
}
.hg-login-card {
  display: grid;
  gap: var(--hg-space-5);
  padding: var(--hg-space-6);
}
.hg-login-or {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--hg-space-3);
  margin: calc(-1 * var(--hg-space-2)) 0;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-login-or::before,
.hg-login-or::after {
  content: '';
  border-top: 1px solid var(--hg-glass-edge);
}
@media (max-width: 52rem) {
  .hg-login {
    grid-template-columns: minmax(0, 26rem);
    gap: var(--hg-space-6);
  }
}
@media (max-width: 30rem) {
  .hg-login {
    padding: var(--hg-space-6) var(--hg-space-4);
    align-content: start;
  }
  .hg-login-card {
    padding: var(--hg-space-5) var(--hg-space-4);
  }
}
</style>
