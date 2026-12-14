#pragma once
/* Tiny DNS server: answers every A query from setup-AP clients with 192.168.4.1,
 * so phones open the setup page automatically (captive portal). */
void captive_dns_start(void);
