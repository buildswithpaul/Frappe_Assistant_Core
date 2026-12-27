<template>
	<div class="credits-band">
		<AllowanceCard v-bind="allowance" />
		<ExtraCreditsCard :balance="quota.credit_balance" @buy-credits="emit('buy-credits')" />
		<MemberLimitsCard :members-at-limit="membersAtLimit" />
	</div>
</template>

<script setup>
import { computed } from "vue";
import AllowanceCard from "./AllowanceCard.vue";
import ExtraCreditsCard from "./ExtraCreditsCard.vue";
import MemberLimitsCard from "./MemberLimitsCard.vue";
import { monthAllowance } from "./usageHelpers";

const props = defineProps({
	quota: { type: Object, required: true },
	membersAtLimit: { type: [Number, String], default: null },
});

const emit = defineEmits(["buy-credits"]);

const allowance = computed(() => monthAllowance(props.quota));
</script>

<style scoped>
.credits-band {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
	gap: 1rem;
	margin-bottom: 1.5rem;
}
</style>
