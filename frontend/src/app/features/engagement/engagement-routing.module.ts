import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { BookingComponent } from './booking/booking.component';
import { MessagingComponent } from './messaging/messaging.component';
import { AnalyticsComponent } from './analytics/analytics.component';

const routes: Routes = [
  { path: 'booking', component: BookingComponent },
  { path: 'messages', component: MessagingComponent },
  { path: 'messaging', component: MessagingComponent },
  { path: 'analytics', component: AnalyticsComponent },
  { path: '', redirectTo: 'messages', pathMatch: 'full' }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class EngagementRoutingModule { }
