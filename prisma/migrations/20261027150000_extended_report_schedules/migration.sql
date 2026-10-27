ALTER TABLE "ReportSchedule" DROP CONSTRAINT "ReportSchedule_config_check";
ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_config_check" CHECK ("report" IN ('products','customers','inventory','options','collections','campaigns') AND "format" IN ('csv','xlsx') AND "days" IN (7,30,90,365) AND "intervalDays" IN (1,7,30));
