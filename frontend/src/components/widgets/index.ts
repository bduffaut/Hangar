import { APP_WIDGET_KINDS, appWidgetCopy, dashboardCopy } from '@hangar/shared'
import { rowsFor } from '../../dashboard/layout.ts'
import { defineDashboardPlugin } from '../../dashboard/types.ts'
import { defineAsyncComponent } from 'vue'
import type { Reading } from './GaugeWidget.vue'

// Each widget loads with the home page that shows it, not with every page: several draw charts,
// and the chart library alone is larger than the rest of the sign-in page.
const ActivityWidget = defineAsyncComponent(() => import('./ActivityWidget.vue'))
const AppWidget = defineAsyncComponent(() => import('./AppWidget.vue'))
const DeparturesWidget = defineAsyncComponent(() => import('./DeparturesWidget.vue'))
const GaugeWidget = defineAsyncComponent(() => import('./GaugeWidget.vue'))
const LauncherWidget = defineAsyncComponent(() => import('./LauncherWidget.vue'))
const MachineWidget = defineAsyncComponent(() => import('./MachineWidget.vue'))
const OutcomesWidget = defineAsyncComponent(() => import('./OutcomesWidget.vue'))
const ProjectsWidget = defineAsyncComponent(() => import('./ProjectsWidget.vue'))
const VisitorsWidget = defineAsyncComponent(() => import('./VisitorsWidget.vue'))

const { widgets: copy, categories } = dashboardCopy
// CPU, memory, disk, and uptime are always on the flight deck above the board; these are the
// readings some machines have and others do not.
const GAUGES: Reading[] = ['temperature', 'battery']

/** The Control Tower's own widgets, registered the same way an external library would. */
export const builtInWidgets = defineDashboardPlugin({
  name: 'hangar',
  install({ registerWidget }) {
    registerWidget({
      id: 'hangar.departures',
      ...copy.departures,
      category: categories.traffic,
      component: DeparturesWidget,
      surface: 'bare',
      size: { w: 12, h: rowsFor(80), minW: 4 },
      sizeToContent: true,
    })
    registerWidget({
      id: 'hangar.launcher',
      ...copy.launcher,
      category: categories.traffic,
      component: LauncherWidget,
      surface: 'bare',
      size: { w: 12, h: rowsFor(120), minW: 3 },
      sizeToContent: true,
    })
    registerWidget({
      id: 'hangar.projects',
      ...copy.projects,
      category: categories.traffic,
      component: ProjectsWidget,
      size: { w: 12, h: rowsFor(260), minW: 4 },
      sizeToContent: true,
    })
    registerWidget({
      id: 'hangar.activity',
      ...copy.activity,
      category: categories.traffic,
      component: ActivityWidget,
      surface: 'bare',
      size: { w: 6, h: rowsFor(200), minW: 3 },
      sizeToContent: true,
    })
    registerWidget({
      id: 'hangar.visitors',
      ...copy.visitors,
      category: categories.traffic,
      component: VisitorsWidget,
      size: { w: 5, h: rowsFor(300), minW: 3 },
      sizeToContent: true,
    })
    registerWidget({
      id: 'hangar.outcomes',
      ...copy.outcomes,
      category: categories.traffic,
      component: OutcomesWidget,
      size: { w: 6, h: rowsFor(240), minW: 3, minH: rowsFor(200) },
    })
    for (const reading of GAUGES) {
      registerWidget({
        id: `hangar.${reading}`,
        ...copy[reading],
        category: categories.instruments,
        adminOnly: true,
        component: GaugeWidget,
        props: { reading },
        size: { w: 3, h: rowsFor(150), minW: 2, minH: rowsFor(120) },
      })
    }
    // Readings from apps' own APIs (D74), each set up with a token on its app's settings.
    for (const kind of APP_WIDGET_KINDS) {
      registerWidget({
        id: `hangar.app.${kind}`,
        title: appWidgetCopy[kind].title,
        description: appWidgetCopy[kind].description,
        category: categories.apps,
        component: AppWidget,
        props: { kind },
        size: { w: 4, h: rowsFor(160), minW: 3 },
        sizeToContent: true,
      })
    }
    registerWidget({
      id: 'hangar.machine',
      ...copy.machine,
      category: categories.machine,
      adminOnly: true,
      component: MachineWidget,
      size: { w: 12, h: rowsFor(96), minW: 4, minH: rowsFor(96) },
    })
  },
})
