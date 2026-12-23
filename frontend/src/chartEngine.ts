import {use} from "echarts/core";
import {LineChart} from "echarts/charts";
import {GridComponent, TooltipComponent, DataZoomComponent} from "echarts/components";
import {CanvasRenderer} from "echarts/renderers";

use([LineChart, GridComponent, TooltipComponent, DataZoomComponent, CanvasRenderer]);
export {init} from "echarts/core";
