package {{PACKAGE}}.client;

import {{PACKAGE}}.{{MOD_CLASS}};
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.client.event.EntityRenderersEvent;

/**
 * 客户端专用入口。只在 Dist.CLIENT 下由 {{MOD_CLASS}} 主动加载，
 * 专用服务器不会加载此类，因此可以安全引用 net.minecraft.client.*。
 */
public final class {{MOD_CLASS}}Client {
    private {{MOD_CLASS}}Client() {
    }

    public static void init(IEventBus modEventBus) {
        modEventBus.addListener({{MOD_CLASS}}Client::registerRenderers);
    }

    private static void registerRenderers(EntityRenderersEvent.RegisterRenderers event) {
        event.registerEntityRenderer({{MOD_CLASS}}.{{EFFECT_CONST}}.get(), {{EFFECT_CLASS}}Renderer::new);
    }
}
