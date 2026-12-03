// The one place frappe-ui components enter the chat code. frappe-ui's package `exports`
// only exposes the barrel, which drags in the whole library; the `@fui/` alias reaches the
// component files on disk so each build only bundles what is imported here.
export { default as Button } from "@fui/Button/Button.vue";
export { default as Badge } from "@fui/Badge/Badge.vue";
export { default as Checkbox } from "@fui/Checkbox/Checkbox.vue";
export { default as TextInput } from "@fui/TextInput/TextInput.vue";
export { default as Textarea } from "@fui/Textarea/Textarea.vue";
