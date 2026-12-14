#include "captive_dns.h"
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lwip/sockets.h"
#include "esp_log.h"

static const char *TAG = "dns";

static void dns_task(void *arg)
{
    int sock = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    struct sockaddr_in addr = {.sin_family = AF_INET, .sin_port = htons(53), .sin_addr.s_addr = htonl(INADDR_ANY)};
    if (sock < 0 || bind(sock, (struct sockaddr *)&addr, sizeof(addr)) < 0) {
        ESP_LOGE(TAG, "Cannot bind UDP/53");
        vTaskDelete(NULL);
        return;
    }
    uint8_t buf[512];
    for (;;) {
        struct sockaddr_in from;
        socklen_t fl = sizeof(from);
        int len = recvfrom(sock, buf, sizeof(buf) - 16, 0, (struct sockaddr *)&from, &fl);
        if (len < 12) {
            continue;
        }
        /* Only answer clients of the setup AP (192.168.4.0/24). */
        const uint8_t *ip = (const uint8_t *)&from.sin_addr.s_addr;
        if (ip[0] != 192 || ip[1] != 168 || ip[2] != 4) {
            continue;
        }
        if ((buf[2] & 0x80) || buf[4] != 0 || buf[5] != 1) {
            continue; /* not a single-question query */
        }
        int p = 12;
        while (p < len && buf[p] != 0) {
            p += buf[p] + 1;
        }
        p += 5; /* zero byte + QTYPE + QCLASS */
        if (p > len) {
            continue;
        }
        uint16_t qtype = (buf[p - 4] << 8) | buf[p - 3];
        buf[2] = 0x84; /* response, authoritative */
        buf[3] = 0x80; /* recursion available, no error */
        buf[6] = 0;
        buf[7] = (qtype == 1) ? 1 : 0;
        memset(&buf[8], 0, 4);
        if (qtype == 1) {
            const uint8_t ans[] = {0xC0, 0x0C, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 192, 168, 4, 1};
            memcpy(&buf[p], ans, sizeof(ans));
            p += sizeof(ans);
        }
        sendto(sock, buf, p, 0, (struct sockaddr *)&from, fl);
    }
}

void captive_dns_start(void)
{
    xTaskCreate(dns_task, "captive_dns", 3072, NULL, 4, NULL);
}
