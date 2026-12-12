import { Show, createMemo } from "solid-js";
import { useApp } from "../shell/context.ts";
import { bedChamberHeatersOf, bedChamberNotice } from "../om/bedChamberHeaters.ts";
import { heaterSeries } from "../om/heaterSeries.ts";
import { groundOf, theme } from "../shell/theme.ts";
import { TemperatureChart, type ChartSeries } from "../charts/TemperatureChart.tsx";

/**
 * Live heater temperatures. One chart series per heater, in heater order — the
 * chart aligns series to column index. Labels and colours come from
 * heaterSeries, which keeps the bed's gold out of the tool palette so no two
 * lines look alike.
 *
 * Content-only body; chrome comes from the compose registry
 * (compose/defs.ts "temperatures") or the legacy wrapper below.
 */
export function TemperaturesBody() {
	const app = useApp();
	const bedChamber = createMemo(() => bedChamberHeatersOf(app.om.om));
	const chartSeries = createMemo<ChartSeries[]>(() =>
		heaterSeries({
			heaters: app.om.om.heat.heaters,
			bedChamber: bedChamber(),
			tools: app.om.om.tools,
		}, app.config.config.heaterColors, groundOf(theme())),
	);

	return (
		<>
			{/* Only on a firmware line this build does not know: no line is then
			    drawn as the bed, and the card says why instead of guessing one. */}
			<Show when={bedChamberNotice(bedChamber())}>
				{text => <p class="hint">{text()}</p>}
			</Show>
			<Show when={chartSeries().length} fallback={<p class="job-empty">Waiting…</p>}>
				<TemperatureChart data={app.temps.data} series={chartSeries()} />
			</Show>
		</>
	);
}
