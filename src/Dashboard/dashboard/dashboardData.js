export const dashboardMetricLabels = [
  "Total Patients", "Appointment Today", "Referrals Today", "On-Going Consultation",
  "Appointments Completed", "Total Specialists", "Total Medical Officers", "Total Allied Medical Officers", "Total Facilities"
];
// Overview cards in display rows. Row one holds the five totals, row two the four operational counts.
export const dashboardMetricRows = [
  ["Total Patients", "Total Specialists", "Total Medical Officers", "Total Allied Medical Officers", "Total Facilities"],
  ["Appointment Today", "Referrals Today", "On-Going Consultation", "Appointments Completed"],
];
export const isDashboardData = value =>
  ["overview", "appointmentTrend", "referralTrend", "attentionNeeded", "recentActivities", "topFacilities", "topSpecialists"].every(key => Array.isArray(value?.[key])) &&
  dashboardMetricLabels.every(label => value.overview.some(item => item.label === label && Number.isFinite(item.value) && item.value >= 0)) &&
  [...value.appointmentTrend, ...value.referralTrend].every(point => typeof point.label === "string" && Number.isFinite(point.value) && point.value >= 0);
