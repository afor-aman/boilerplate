'use client';

import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuItem,
    SidebarMenuButton,
} from '@/components/ui/sidebar';
import { SidebarCreditStatus } from './sidebar-credit-status';

export function AppSidebar() {
    return (
        <Sidebar>
            <SidebarHeader>
                <div className="p-2">
                    <h2 className="text-lg font-semibold">Dashboard</h2>
                </div>
                <SidebarCreditStatus />
            </SidebarHeader>

            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupLabel>Navigation</SidebarGroupLabel>
                    <SidebarGroupContent>
                        <SidebarMenu>
                            {/* Placeholder for future menu items */}
                            <SidebarMenuItem>
                                <SidebarMenuButton>
                                    <span>Coming soon...</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
                <div className="p-2">
                    <p className="text-xs text-muted-foreground">More features coming soon</p>
                </div>
            </SidebarFooter>
        </Sidebar>
    );
}
