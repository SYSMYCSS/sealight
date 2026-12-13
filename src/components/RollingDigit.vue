<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  char: { type: String, required: true }
})

const current = ref(props.char)
const previous = ref('')
const rolling = ref(false)
let timer = 0

watch(
  () => props.char,
  (value, old) => {
    if (value === current.value) return
    previous.value = old
    current.value = value
    rolling.value = true
    window.clearTimeout(timer)
    // 旧数字退场结束后收走，避免它长期压在下面
    timer = window.setTimeout(() => {
      rolling.value = false
      previous.value = ''
    }, 380)
  }
)

onBeforeUnmount(() => window.clearTimeout(timer))
</script>

<template>
  <span class="roll-digit" :class="{ 'is-rolling': rolling }">
    <span v-if="rolling" class="roll-face is-old" aria-hidden="true">{{ previous }}</span>
    <span :key="current" class="roll-face is-new" aria-hidden="true">{{ current }}</span>
  </span>
</template>

<style scoped>
.roll-digit {
  position: relative;
  display: inline-block;
  width: 1ch;
  height: 1em;
  vertical-align: top;
}

/* 数字用等宽字形，槽位固定 1ch，滚动时不会把整行撑开 */
.roll-face {
  position: absolute;
  inset: 0;
  line-height: 1;
  text-align: center;
}

.roll-digit.is-rolling .roll-face {
  will-change: transform, opacity, filter;
}

.roll-digit.is-rolling .is-old {
  animation: digit-out 0.18s cubic-bezier(0.55, 0, 1, 0.45) both;
}

.roll-digit.is-rolling .is-new {
  animation: digit-in 0.32s cubic-bezier(0.16, 1, 0.3, 1) both;
}

@keyframes digit-out {
  0% {
    opacity: 1;
    transform: translateY(0) scale(1);
    filter: blur(0);
  }
  40% {
    opacity: 0.55;
  }
  100% {
    opacity: 0;
    transform: translateY(-0.18em) scale(1.02);
    filter: blur(3px);
  }
}

@keyframes digit-in {
  0% {
    opacity: 0;
    transform: translateY(0.26em) scale(0.97);
    filter: blur(3px);
  }
  45% {
    opacity: 1;
    filter: blur(0);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
    filter: blur(0);
  }
}
</style>
