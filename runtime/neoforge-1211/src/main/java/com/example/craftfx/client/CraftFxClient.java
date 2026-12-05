package com.example.craftfx.client;

import com.example.craftfx.CraftFx;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.client.event.EntityRenderersEvent;

/**
 * 客户端专用事件入口。只在 {@code Dist.CLIENT} 下由 {@code CraftFx} 主动加载，
 * 专用服务器不会触碰这个类，因此可以安全引用 net.minecraft.client.*。
 */
public final class CraftFxClient {
    private CraftFxClient() {
    }

    public static void init(IEventBus modEventBus) {
        modEventBus.addListener(CraftFxClient::registerRenderers);
    }

    private static void registerRenderers(EntityRenderersEvent.RegisterRenderers event) {
        event.registerEntityRenderer(CraftFx.AURA.get(), AuraRenderer::new);
    }
}
